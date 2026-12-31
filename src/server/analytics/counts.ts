import "server-only";

import { Prisma, type CountKind, type PrismaClient } from "@/generated/prisma/client";
import { countableSearch, countedPage, referrerHost } from "@/lib/analytics/privacy";
import { getServerEnv } from "@/server/env";
import { searchArticles } from "@/server/search/search";

/**
 * Built-in analytics. It adds one to a total per day and stores nothing about the visitor, so it
 * can say how often a page was opened but never by whom, or by how many different people.
 */
export const analyticsEnabled = () =>
  getServerEnv().env.ANALYTICS_PROVIDER === "builtin" &&
  !getServerEnv().env.INTEGRATIONS_DISABLED.includes("analytics");

/** Different keys kept per kind and day, so a flood of made-up values cannot fill the table. */
const MAX_KEYS_PER_DAY = 2_000;
/** Totals are deleted after this many days. */
export const KEEP_DAYS = 400;
/** After this many days, search words used fewer than RARE_SEARCHES times are deleted. */
export const KEEP_RARE_SEARCH_DAYS = 30;
export const RARE_SEARCHES = 3;

const DAY_MS = 86_400_000;
const dayString = (d: Date) => d.toISOString().slice(0, 10);

export async function addCount(
  db: PrismaClient,
  kind: CountKind,
  key: string,
  now = new Date(),
): Promise<void> {
  const day = dayString(now);
  await db.$executeRaw`
    INSERT INTO "daily_counts" ("day", "kind", "key", "count")
    SELECT ${day}::date, ${kind}::"CountKind", ${key.slice(0, 200)}, 1
    WHERE EXISTS (
        SELECT 1 FROM "daily_counts"
        WHERE "day" = ${day}::date AND "kind" = ${kind}::"CountKind" AND "key" = ${key.slice(0, 200)})
      OR (SELECT count(*) FROM "daily_counts"
          WHERE "day" = ${day}::date AND "kind" = ${kind}::"CountKind") < ${MAX_KEYS_PER_DAY}
    ON CONFLICT ("day", "kind", "key") DO UPDATE SET "count" = "daily_counts"."count" + 1`;
}

export interface Visit {
  path?: unknown;
  /** Host of the site the visit came from; sent for the first page only. */
  from?: unknown;
  /** Search words, on the first page of search results. */
  q?: unknown;
}

/** Count one page view. What the browser says is only believed if it names a real public page. */
export async function countVisit(
  db: PrismaClient,
  visit: Visit,
  ownHost: string,
  now = new Date(),
): Promise<boolean> {
  const page = typeof visit.path === "string" ? countedPage(visit.path) : null;
  if (!page) return false;
  if (page.article && !(await db.searchDocument.findFirst({ where: { path: page.key } })))
    return false;
  await addCount(db, "VIEW", page.key, now);
  const from = referrerHost(visit.from, ownHost);
  if (from) await addCount(db, "REFERRER", from, now);
  const q = page.key === "/search" ? countableSearch(visit.q) : null;
  if (q) {
    // Asked of the index here, so a browser cannot claim that a search found nothing.
    const { total } = await searchArticles(db, { q });
    await addCount(db, total > 0 ? "SEARCH" : "SEARCH_EMPTY", q, now);
  }
  return true;
}

export interface CountRow {
  key: string;
  count: number;
}

/** Totals by key over the last `days` days (today included), highest first. */
export async function topKeys(
  db: PrismaClient,
  kind: CountKind,
  days: number,
  limit: number,
  now = new Date(),
): Promise<CountRow[]> {
  const rows = await db.dailyCount.groupBy({
    by: ["key"],
    where: { kind, day: { gte: firstDay(days, now) } },
    _sum: { count: true },
    orderBy: [{ _sum: { count: "desc" } }, { key: "asc" }],
    take: limit,
  });
  return rows.map((r) => ({ key: r.key, count: r._sum.count ?? 0 }));
}

function firstDay(days: number, now: Date): Date {
  return new Date(Date.parse(dayString(now)) - (days - 1) * DAY_MS);
}

export interface DayTotal {
  /** ISO date, UTC. */
  day: string;
  count: number;
}

/** One entry per day, with zeros for quiet days. */
export async function viewsPerDay(
  db: PrismaClient,
  days: number,
  now = new Date(),
): Promise<DayTotal[]> {
  const from = firstDay(days, now);
  const rows = await db.dailyCount.groupBy({
    by: ["day"],
    where: { kind: "VIEW", day: { gte: from } },
    _sum: { count: true },
  });
  const counts = new Map(rows.map((r) => [dayString(r.day), r._sum.count ?? 0]));
  return Array.from({ length: days }, (_, i) => {
    const day = dayString(new Date(from.getTime() + i * DAY_MS));
    return { day, count: counts.get(day) ?? 0 };
  });
}

/** Views in the `days` days before the current period, or null if counting began later. */
export async function previousViews(
  db: PrismaClient,
  days: number,
  now = new Date(),
): Promise<number | null> {
  const end = firstDay(days, now);
  const start = new Date(end.getTime() - days * DAY_MS);
  const first = await db.dailyCount.aggregate({ where: { kind: "VIEW" }, _min: { day: true } });
  if (!first._min.day || first._min.day > start) return null;
  const sum = await db.dailyCount.aggregate({
    where: { kind: "VIEW", day: { gte: start, lt: end } },
    _sum: { count: true },
  });
  return sum._sum.count ?? 0;
}

/**
 * Searches to show publicly. Only words that are the name of a published subject qualify, used at
 * least five times in 30 days, so nothing a single reader typed can appear on the homepage.
 */
export async function popularSearches(db: PrismaClient, limit = 8): Promise<string[]> {
  const rows = await db.$queryRaw<{ title: string }[]>(Prisma.sql`
    SELECT d."title"
    FROM "search_documents" d
    JOIN "daily_counts" c ON c."kind" = 'SEARCH' AND c."day" > CURRENT_DATE - 30
      AND (lower(hv_unaccent(d."title")) = hv_unaccent(c."key")
        OR EXISTS (SELECT 1 FROM unnest(d."names") n WHERE lower(hv_unaccent(n)) = hv_unaccent(c."key")))
    GROUP BY d."articleId", d."title"
    HAVING sum(c."count") >= 5
    ORDER BY sum(c."count") DESC, d."title"
    LIMIT ${limit}`);
  return rows.map((r) => r.title);
}

/** Deletes what is no longer needed: old totals, rare searches, expired sessions and limits. */
export async function runMaintenance(db: PrismaClient, now = new Date()) {
  const before = (days: number) => new Date(Date.parse(dayString(now)) - days * DAY_MS);
  const [counts, searches, sessions, verifications, limits] = await Promise.all([
    db.dailyCount.deleteMany({ where: { day: { lt: before(KEEP_DAYS) } } }),
    db.$executeRaw`
      DELETE FROM "daily_counts" WHERE "kind" IN ('SEARCH', 'SEARCH_EMPTY')
        AND "day" < ${dayString(before(KEEP_RARE_SEARCH_DAYS))}::date
        AND "key" IN (
          SELECT "key" FROM "daily_counts" WHERE "kind" IN ('SEARCH', 'SEARCH_EMPTY')
          GROUP BY "key" HAVING sum("count") < ${RARE_SEARCHES})`,
    db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.rateLimit.deleteMany({ where: { lastRequest: { lt: BigInt(now.getTime() - DAY_MS) } } }),
  ]);
  return {
    counts: counts.count,
    searches,
    sessions: sessions.count,
    verifications: verifications.count,
    limits: limits.count,
  };
}
