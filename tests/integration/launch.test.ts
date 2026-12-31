import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/roles";
import {
  addCount,
  countVisit,
  KEEP_DAYS,
  popularSearches,
  previousViews,
  runMaintenance,
  topKeys,
  viewsPerDay,
} from "@/server/analytics/counts";
import { reportServerError } from "@/server/analytics/errors";
import { loadArticle } from "@/server/content/load-article";
import { publishArticle } from "@/server/content/publish";
import { approveResearch, submitForReview } from "@/server/content/workflow";
import { getDb } from "@/server/db/client";
import { publishedTopicPaths } from "@/server/home/topics";
import { setBookmark } from "@/server/readers/library";
import { deletionBlocker, exportAccount } from "@/server/users/account";

/** Counting, homepage subjects, maintenance, and a reader's right to their own data. */
const buganda = JSON.parse(readFileSync("data/articles/buganda-kingdom.json", "utf8"));
const person = (id: string, role: Role) => ({ id, email: `${id}@launch.invalid`, role });
const reader = person("la-reader", "USER");
const editor = person("la-editor", "EDITOR");
const owner = person("la-owner", "SUPER_ADMINISTRATOR");
const HOST = "history.example";
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
let db: PrismaClient;
let articleId: string;

beforeAll(async () => {
  db = getDb();
  for (const u of [reader, editor, owner])
    await db.user.create({ data: { id: u.id, name: u.id, email: u.email, role: u.role } });
  await db.entity.create({
    data: { wikidataId: "Q473748", kind: "KINGDOM", slug: "buganda", name: "Buganda" },
  });
  ({ articleId } = await loadArticle(db, buganda));
});

afterAll(async () => {
  await db.$disconnect();
});

const views = async () => (await viewsPerDay(db, 1))[0]!.count;

it("does not count, or link from the homepage, an article nobody can read", async () => {
  expect(await countVisit(db, { path: "/kingdoms/buganda" }, HOST)).toBe(false);
  expect(await views()).toBe(0);
  expect(await publishedTopicPaths(db, ["Buganda"])).toEqual({});
});

describe("with a published article", () => {
  beforeAll(async () => {
    await submitForReview(db, editor, articleId);
    await approveResearch(db, editor, articleId);
    await publishArticle(db, editor, articleId);
  });

  it("links the homepage subject to it, and no other subject it mentions", async () => {
    expect(await publishedTopicPaths(db, ["The Buganda", "Mutesa I", "Uganda", "Buganda"])).toEqual(
      { "The Buganda": "/kingdoms/buganda", Buganda: "/kingdoms/buganda" },
    );
  });

  it("adds up visits by page and site, believing only real pages", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () => countVisit(db, { path: "/kingdoms/buganda" }, HOST)),
    );
    await countVisit(db, { path: "/", from: "www.example.org" }, HOST);
    await countVisit(db, { path: "/", from: HOST }, HOST);
    for (const path of ["/kingdoms/made-up", "/admin", "/profile", 7, null])
      expect(await countVisit(db, { path }, HOST)).toBe(false);
    expect(await topKeys(db, "VIEW", 7, 10)).toEqual([
      { key: "/kingdoms/buganda", count: 10 },
      { key: "/", count: 2 },
    ]);
    expect(await topKeys(db, "REFERRER", 7, 10)).toEqual([{ key: "example.org", count: 1 }]);
    const week = await viewsPerDay(db, 7);
    expect(week.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 0, 12]);
  });

  it("sorts searches by what the index finds, and keeps personal details out", async () => {
    for (const q of ["Buganda", "zzz nothing", "someone@example.org"])
      await countVisit(db, { path: "/search", q }, HOST);
    expect(await topKeys(db, "SEARCH", 7, 10)).toEqual([{ key: "buganda", count: 1 }]);
    expect(await topKeys(db, "SEARCH_EMPTY", 7, 10)).toEqual([{ key: "zzz nothing", count: 1 }]);
  });

  it("shows a search publicly only when it names a published subject and is common", async () => {
    expect(await popularSearches(db)).toEqual([]);
    for (let i = 0; i < 6; i++) {
      await addCount(db, "SEARCH", "buganda");
      await addCount(db, "SEARCH", "my neighbour's name");
    }
    expect(await popularSearches(db)).toEqual([buganda.title]);
  });

  it("gives a reader their own data, without secrets", async () => {
    await setBookmark(db, reader, articleId, true);
    await db.session.create({
      data: { id: "la-s", token: "la-secret-token", userId: reader.id, expiresAt: daysAgo(-1) },
    });
    await db.account.create({
      data: {
        id: "la-a",
        accountId: reader.id,
        providerId: "credential",
        userId: reader.id,
        password: "la-secret-hash",
      },
    });
    const data = await exportAccount(db, reader.id);
    expect(data.account).toMatchObject({ email: reader.email, bookmarks: [{}], sessions: [{}] });
    expect(JSON.stringify(data)).not.toContain("la-secret");
    expect(JSON.stringify(data)).not.toContain(editor.email);
  });
});

it("compares with an earlier period only if it was counted in full", async () => {
  expect(await previousViews(db, 7)).toBeNull();
  await addCount(db, "VIEW", "/", daysAgo(20));
  await addCount(db, "VIEW", "/", daysAgo(8));
  expect(await previousViews(db, 7)).toBe(1);
});

it("counts an error by route and hides addresses in its message", async () => {
  await reportServerError(
    new Error("connect postgresql://user:hunter2@db/x"),
    { path: "/kingdoms/x?q=secret", method: "GET" },
    { routePath: "/(public)/kingdoms/[slug]", routeType: "render" },
  );
  expect(await topKeys(db, "ERROR", 1, 5)).toEqual([
    { key: "/(public)/kingdoms/[slug]", count: 1 },
  ]);
});

it("deletes old totals, rare searches and expired sign-ins, and keeps the rest", async () => {
  await addCount(db, "VIEW", "/", daysAgo(KEEP_DAYS + 1));
  await addCount(db, "SEARCH", "rare words", daysAgo(31));
  for (let i = 0; i < 3; i++) await addCount(db, "SEARCH", "common words", daysAgo(31));
  await addCount(db, "SEARCH", "new words");
  await db.session.create({
    data: { id: "la-old", token: "la-old", userId: reader.id, expiresAt: daysAgo(1) },
  });
  expect(await runMaintenance(db)).toMatchObject({ counts: 1, searches: 1, sessions: 1 });
  const left = (await topKeys(db, "SEARCH", 60, 20)).map((r) => r.key);
  expect(left).toEqual(expect.arrayContaining(["common words", "new words", "buganda"]));
  expect(left).not.toContain("rare words");
  expect(await db.session.count({ where: { userId: reader.id } })).toBe(1);
});

it("never leaves the site without a Super Administrator", async () => {
  expect(await deletionBlocker(db, reader.id)).toBeNull();
  expect(await deletionBlocker(db, owner.id)).toMatch(/last Super Administrator/);
  await db.user.create({
    data: { id: "la-two", name: "two", email: "two@launch.invalid", role: "SUPER_ADMINISTRATOR" },
  });
  expect(await deletionBlocker(db, owner.id)).toBeNull();
});
