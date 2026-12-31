import "server-only";

import type { EntityKind, Prisma, PrismaClient } from "@/generated/prisma/client";
import { articlePath } from "@/lib/content/paths";
import type { MultiPolygon } from "@/lib/geo/boundary";
import {
  chronologicalSortKey,
  formatHistoricalDate,
  fromAstronomicalYear,
  yearSpan,
} from "@/lib/history/dates";
import { layoutFamilyTree, type TreeLink, type TreeLayout } from "@/lib/history/family-tree";
import { canQuiz, type QuizFact } from "@/lib/quiz/build";
import { formatDateRow, formatDateRowRange, fromDateRow } from "./date-row";

/**
 * What the public timeline, map and family trees may show. One rule for all of them: a fact
 * appears only when an editor has verified the claim that states it, and the claim cites a source.
 * Nothing is inferred: a missing date, link or place is left out, never filled in.
 *
 * Living people are left out unless they hold a verified public office, meaning one an editor has
 * assigned to a state ("ambassador" on its own is not enough). Anyone without a recorded
 * death counts as possibly living, unless born more than 110 years ago.
 */

const PUBLIC_ARTICLE = ["PUBLISHED", "UPDATED"] as const;
const verified = { verification: "VERIFIED", citations: { some: {} } } as const;

const evidenceInclude = {
  date: true,
  citations: {
    include: { source: { select: { title: true, url: true } } },
    orderBy: { position: "asc" },
  },
} satisfies Prisma.HistoricalClaimInclude;

export interface Evidence {
  title: string;
  url: string | null;
  locator: string | null;
}

/** One line per source. Wikidata locators are statement ids, useful to editors only. */
function toEvidence(
  citations: { locator: string | null; source: { title: string; url: string | null } }[],
): Evidence[] {
  const list = new Map<string, Evidence>();
  for (const c of citations) {
    const locator = c.locator && !/^[Qq]\d+\$/.test(c.locator) ? c.locator : null;
    list.set(`${c.source.title}|${c.source.url}|${locator}`, {
      title: c.source.title,
      url: c.source.url,
      locator,
    });
  }
  return [...list.values()];
}

const certaintyLabel: Record<string, string | null> = {
  DOCUMENTED: null,
  TRADITIONAL: "by tradition",
  PROBABLE: "probable",
  UNCERTAIN: "uncertain",
  DISPUTED: "sources disagree",
};

type PersonDates = {
  isLiving: boolean;
  entity: { startDate: { year: number } | null; endDate: unknown };
};
export function mayBeLiving(person: PersonDates, thisYear = new Date().getUTCFullYear()): boolean {
  if (person.entity.endDate) return false;
  if (person.isLiving) return true;
  const born = person.entity.startDate?.year;
  return born === undefined || born > thisYear - 110;
}

const personForLiving = {
  select: {
    isLiving: true,
    entity: { select: { startDate: { select: { year: true } }, endDate: true } },
  },
} as const;

/** The public page of an entity: its published article, if it has one with a page. */
const entityArticle = {
  where: { status: { in: [...PUBLIC_ARTICLE] }, deletedAt: null },
  select: { slug: true, template: true },
  take: 1,
};
const hrefOf = (articles: { slug: string; template: string }[]) =>
  articles[0] ? articlePath(articles[0].template, articles[0].slug) : null;

// ------------------------------------------------------------------------------- timeline

export const TIMELINE_KINDS = ["event", "reign", "state", "life"] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  title: string;
  /** Human-readable date or range, with its precision and "c." kept. */
  when: string;
  /** Astronomical years, for drawing only. */
  from: number;
  to: number;
  /** The end is not recorded (or it continues): drawn without a closing edge. */
  openEnd: boolean;
  sortKey: number;
  certainty: string | null;
  href: string | null;
  sources: Evidence[];
}

const LIFE = ["P569", "P570"];
const STATE = ["P571", "P576"];

/** Everything about one subject: itself, its office holders, linked events and its article. */
async function aboutFilter(db: PrismaClient, slug: string) {
  const subject = await db.entity.findFirst({
    where: { slug, deletedAt: null, kind: { not: "PERSON" } },
    select: { id: true, name: true },
    orderBy: { kind: "asc" },
  });
  if (!subject) return null;
  const [terms, relations] = await Promise.all([
    db.leadershipTerm.findMany({
      where: { office: { jurisdictionId: subject.id }, claim: verified },
      select: { personId: true },
    }),
    db.entityRelation.findMany({
      where: { toId: subject.id, from: { kind: "EVENT" } },
      select: { fromId: true },
    }),
  ]);
  return {
    subject,
    entityIds: [subject.id, ...terms.map((t) => t.personId), ...relations.map((r) => r.fromId)],
  };
}

export async function getTimeline(
  db: PrismaClient,
  options: { about?: string; kinds?: TimelineKind[] } = {},
): Promise<{ about: string | null; items: TimelineItem[] }> {
  const about = options.about ? await aboutFilter(db, options.about) : null;
  if (options.about && !about) return { about: null, items: [] };
  const entityScope = about ? { entityId: { in: about.entityIds } } : {};
  const kinds = new Set(options.kinds?.length ? options.kinds : TIMELINE_KINDS);

  const [claims, terms] = await Promise.all([
    db.historicalClaim.findMany({
      where: {
        ...verified,
        dateId: { not: null },
        OR: [
          {
            property: { in: [...LIFE, ...STATE, "P585", "event-date"] },
            entity: { deletedAt: null },
            ...entityScope,
          },
          {
            property: "key-date",
            article: {
              status: { in: [...PUBLIC_ARTICLE] },
              deletedAt: null,
              ...(about ? { primaryEntityId: about.subject.id } : {}),
            },
          },
        ],
      },
      include: {
        ...evidenceInclude,
        article: { select: { slug: true, template: true } },
        entity: {
          select: {
            id: true,
            name: true,
            kind: true,
            person: personForLiving,
            articlesPrimary: entityArticle,
          },
        },
      },
      take: 5000,
    }),
    db.leadershipTerm.findMany({
      where: {
        claim: verified,
        OR: [{ startDateId: { not: null } }, { endDateId: { not: null } }],
        ...(about ? { office: { jurisdictionId: about.subject.id } } : {}),
      },
      include: {
        startDate: true,
        endDate: true,
        office: { select: { name: true, jurisdictionId: true } },
        claim: { include: evidenceInclude },
        person: {
          select: {
            isLiving: true,
            entity: {
              select: {
                name: true,
                startDate: { select: { year: true } },
                endDate: true,
                articlesPrimary: entityArticle,
              },
            },
          },
        },
      },
      take: 2000,
    }),
  ]);

  const items: TimelineItem[] = [];
  const point = (
    c: (typeof claims)[number],
    kind: TimelineKind,
    title: string,
    href: string | null,
  ) => {
    const date = fromDateRow(c.date!);
    const span = yearSpan(date);
    items.push({
      id: c.id,
      kind,
      title,
      when: formatDateRow(c.date)!,
      from: span.from,
      to: span.to,
      openEnd: false,
      sortKey: chronologicalSortKey(date),
      certainty: c.disputeGroup ? certaintyLabel.DISPUTED! : (certaintyLabel[c.certainty] ?? null),
      href,
      sources: toEvidence(c.citations),
    });
  };

  // A beginning and an end of the same state or life, each verified, make one bar.
  const pairs = new Map<string, Record<string, (typeof claims)[number][]>>();
  for (const c of claims) {
    if (c.property === "key-date") {
      point(c, "event", c.statement, c.article && articlePath(c.article.template, c.article.slug));
      continue;
    }
    const entity = c.entity!;
    if (c.property === "event-date" || c.property === "P585") {
      point(c, "event", entity.name, hrefOf(entity.articlesPrimary));
      continue;
    }
    const byProperty = pairs.get(entity.id) ?? {};
    (byProperty[c.property!] ??= []).push(c);
    pairs.set(entity.id, byProperty);
  }
  for (const byProperty of pairs.values()) {
    const all = Object.values(byProperty).flat();
    const entity = all[0]!.entity!;
    const href = hrefOf(entity.articlesPrimary);
    for (const [kind, [startP, endP], startText, endText] of [
      ["state", STATE, "established", "comes to an end"],
      ["life", LIFE, "born", "dies"],
    ] as const) {
      if (kind === "life" && (!entity.person || mayBeLiving(entity.person))) continue;
      const starts = byProperty[startP!] ?? [];
      const ends = byProperty[endP!] ?? [];
      // Several verified dates for the same thing are shown side by side, never silently merged.
      if (starts.length === 1 && ends.length === 1) {
        const [s, e] = [starts[0]!, ends[0]!];
        const [from, to] = [yearSpan(fromDateRow(s.date!)), yearSpan(fromDateRow(e.date!))];
        if (to.to < from.from) continue;
        items.push({
          id: `${kind}-${entity.id}`,
          kind,
          title: entity.name,
          when: formatDateRowRange(s.date, e.date)!,
          from: from.from,
          to: to.to,
          openEnd: false,
          sortKey: chronologicalSortKey(fromDateRow(s.date!)),
          certainty: certaintyLabel[s.certainty] ?? certaintyLabel[e.certainty] ?? null,
          href,
          sources: toEvidence([...s.citations, ...e.citations]),
        });
        continue;
      }
      const several = (n: number) => n > 1;
      for (const [list, text] of [
        [starts, startText],
        [ends, endText],
      ] as const) {
        for (const c of list) {
          point(c, kind, `${entity.name} ${text}`, href);
          if (several(list.length)) items.at(-1)!.certainty = certaintyLabel.DISPUTED!;
        }
      }
    }
  }

  for (const t of terms) {
    if (!t.office.jurisdictionId && mayBeLiving(t.person)) continue;
    const start = t.startDate ?? t.endDate!;
    const from = yearSpan(fromDateRow(start));
    const to = t.endDate ? yearSpan(fromDateRow(t.endDate)) : from;
    items.push({
      id: t.id,
      kind: "reign",
      title: `${t.person.entity.name}, ${t.office.name}`,
      when: t.startDate
        ? formatDateRowRange(t.startDate, t.endDate)!
        : `until ${formatDateRow(t.endDate)}`,
      from: from.from,
      to: Math.max(from.from, to.to),
      openEnd: !t.endDate,
      sortKey: chronologicalSortKey(fromDateRow(start)),
      certainty: certaintyLabel[t.certainty] ?? null,
      href: hrefOf(t.person.entity.articlesPrimary),
      sources: toEvidence(t.claim!.citations),
    });
  }

  return {
    about: about?.subject.name ?? null,
    items: items
      .filter((i) => kinds.has(i.kind))
      .sort((a, b) => a.sortKey - b.sortKey || a.title.localeCompare(b.title)),
  };
}

// ------------------------------------------------------------------------ today in history

export interface DayEntry {
  id: string;
  title: string;
  when: string;
  certainty: string | null;
  href: string | null;
  sources: Evidence[];
}

/**
 * What happened on a day of the year. Only dates known to the exact day count: an event known to
 * its year or month is never placed on a day. The same rules as the timeline apply.
 */
export async function getOnThisDay(
  db: PrismaClient,
  month: number,
  day: number,
): Promise<DayEntry[]> {
  const onDay = { precision: "DAY" as const, month, day };
  const [claims, terms] = await Promise.all([
    db.historicalClaim.findMany({
      where: {
        ...verified,
        date: onDay,
        OR: [
          {
            property: { in: [...LIFE, ...STATE, "P585", "event-date"] },
            entity: { deletedAt: null },
          },
          {
            property: "key-date",
            article: { status: { in: [...PUBLIC_ARTICLE] }, deletedAt: null },
          },
        ],
      },
      include: {
        ...evidenceInclude,
        article: { select: { slug: true, template: true } },
        entity: {
          select: { name: true, person: personForLiving, articlesPrimary: entityArticle },
        },
      },
      take: 200,
    }),
    db.leadershipTerm.findMany({
      where: { claim: verified, OR: [{ startDate: onDay }, { endDate: onDay }] },
      include: {
        startDate: true,
        endDate: true,
        office: { select: { name: true, jurisdictionId: true } },
        claim: { include: evidenceInclude },
        person: {
          select: {
            ...personForLiving.select,
            entity: {
              select: {
                ...personForLiving.select.entity.select,
                name: true,
                articlesPrimary: entityArticle,
              },
            },
          },
        },
      },
      take: 200,
    }),
  ]);

  const VERB: Record<string, string> = {
    P569: " is born",
    P570: " dies",
    P571: " is established",
    P576: " comes to an end",
  };
  const entries: (DayEntry & { sortKey: number })[] = [];
  for (const c of claims) {
    const isLife = LIFE.includes(c.property ?? "");
    if (isLife && (!c.entity?.person || mayBeLiving(c.entity.person))) continue;
    entries.push({
      id: c.id,
      title:
        c.property === "key-date" ? c.statement : `${c.entity!.name}${VERB[c.property!] ?? ""}`,
      when: formatDateRow(c.date)!,
      certainty: c.disputeGroup ? certaintyLabel.DISPUTED! : (certaintyLabel[c.certainty] ?? null),
      href: c.article
        ? articlePath(c.article.template, c.article.slug)
        : hrefOf(c.entity!.articlesPrimary),
      sources: toEvidence(c.citations),
      sortKey: chronologicalSortKey(fromDateRow(c.date!)),
    });
  }
  for (const t of terms) {
    if (!t.office.jurisdictionId && mayBeLiving(t.person)) continue;
    for (const [date, what] of [
      [t.startDate, "takes office as"],
      [t.endDate, "leaves office as"],
    ] as const) {
      if (!date || date.precision !== "DAY" || date.month !== month || date.day !== day) continue;
      entries.push({
        id: `${t.id}-${what}`,
        title: `${t.person.entity.name} ${what} ${t.office.name}`,
        when: formatDateRow(date)!,
        certainty: certaintyLabel[t.certainty] ?? null,
        href: hrefOf(t.person.entity.articlesPrimary),
        sources: toEvidence(t.claim!.citations),
        sortKey: chronologicalSortKey(fromDateRow(date)),
      });
    }
  }
  return entries
    .sort((a, b) => a.sortKey - b.sortKey || a.title.localeCompare(b.title))
    .map(({ sortKey: _sortKey, ...entry }) => entry);
}

/** Facts a quiz can ask about: one exact year or finer, firmly documented, with a source. */
export async function getQuizFacts(
  db: PrismaClient,
  about?: string,
): Promise<{ about: string | null; facts: QuizFact[] }> {
  const timeline = await getTimeline(db, { about });
  return { about: timeline.about, facts: quizFactsFrom(timeline.items) };
}

const quizFactsFrom = (items: TimelineItem[]): QuizFact[] =>
  items
    .filter(
      (i) =>
        // Lives, reigns and states are spans; only events are statements with one date.
        i.kind === "event" && i.from === i.to && !i.certainty && !/uncertain|^c\./.test(i.when),
    )
    .map((i) => ({
      id: i.id,
      statement: i.title,
      when: i.when,
      year: i.from,
      yearLabel: formatHistoricalDate({
        year: fromAstronomicalYear(i.from),
        precision: "year",
      }),
      href: i.href,
      source: i.sources[0]?.title ?? null,
    }));

// ------------------------------------------------------------------------------------ map

export interface MapPlace {
  id: string;
  name: string;
  /** "place", "state" or "event": decides the marker. */
  kind: "place" | "state" | "event";
  lat: number;
  lon: number;
  when: string | null;
  /** Astronomical years it is shown for; null means "no verified date", shown for every year. */
  from: number | null;
  to: number | null;
  positionUncertain: boolean;
  certainty: string | null;
  href: string | null;
  sources: Evidence[];
}

export interface MapBorder {
  id: string;
  name: string;
  label: string;
  geometry: MultiPolygon;
  when: string | null;
  from: number | null;
  to: number | null;
  approximate: boolean;
  source: Evidence;
  attribution: string;
  license: string;
}

const STATE_KINDS: EntityKind[] = [
  "COUNTRY",
  "TERRITORY",
  "HISTORICAL_STATE",
  "KINGDOM",
  "EMPIRE",
  "CIVILIZATION",
];

export async function getMap(
  db: PrismaClient,
): Promise<{ places: MapPlace[]; borders: MapBorder[] }> {
  const [positions, boundaries] = await Promise.all([
    db.historicalClaim.findMany({
      where: { ...verified, property: "P625", entity: { deletedAt: null } },
      include: {
        ...evidenceInclude,
        entity: {
          select: {
            id: true,
            name: true,
            kind: true,
            location: { select: { positionUncertain: true } },
            articlesPrimary: entityArticle,
            claims: {
              where: { ...verified, property: { in: STATE }, dateId: { not: null } },
              include: evidenceInclude,
            },
            eventsAtLocation: {
              where: { entity: { deletedAt: null } },
              select: {
                entity: {
                  select: {
                    id: true,
                    name: true,
                    articlesPrimary: entityArticle,
                    claims: {
                      where: { ...verified, property: "event-date", dateId: { not: null } },
                      include: evidenceInclude,
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 3000,
    }),
    db.historicalBoundary.findMany({
      where: {
        reviewStatus: "APPROVED",
        license: { publishable: true },
        entity: { deletedAt: null },
      },
      include: {
        startDate: true,
        endDate: true,
        license: { select: { name: true } },
        entity: { select: { name: true } },
      },
      take: 300,
    }),
  ]);

  const places: MapPlace[] = [];
  const seen = new Set<string>();
  for (const claim of positions) {
    const value = claim.value as { latitude?: number; longitude?: number } | null;
    const entity = claim.entity!;
    if (typeof value?.latitude !== "number" || typeof value.longitude !== "number") continue;
    if (seen.has(entity.id)) continue;
    seen.add(entity.id);
    const start = entity.claims.find((c) => c.property === "P571");
    const end = entity.claims.find((c) => c.property === "P576");
    const at = { lat: value.latitude, lon: value.longitude };
    const positionUncertain =
      entity.location?.positionUncertain === true || claim.certainty === "UNCERTAIN";
    places.push({
      id: entity.id,
      name: entity.name,
      kind: STATE_KINDS.includes(entity.kind) ? "state" : "place",
      ...at,
      when: start || end ? formatDateRowRange(start?.date ?? null, end?.date ?? null) : null,
      from: start ? yearSpan(fromDateRow(start.date!)).from : null,
      to: end ? yearSpan(fromDateRow(end.date!)).to : null,
      positionUncertain,
      certainty: certaintyLabel[claim.certainty] ?? null,
      href: hrefOf(entity.articlesPrimary),
      sources: toEvidence([
        ...claim.citations,
        ...(start?.citations ?? []),
        ...(end?.citations ?? []),
      ]),
    });
    for (const { entity: event } of entity.eventsAtLocation) {
      const dated = event.claims[0];
      if (!dated) continue;
      const span = yearSpan(fromDateRow(dated.date!));
      places.push({
        id: event.id,
        name: event.name,
        kind: "event",
        ...at,
        when: formatDateRow(dated.date),
        from: span.from,
        to: span.to,
        positionUncertain,
        certainty: certaintyLabel[dated.certainty] ?? null,
        href: hrefOf(event.articlesPrimary),
        sources: toEvidence(dated.citations),
      });
    }
  }
  return {
    places,
    borders: boundaries.map((b) => ({
      id: b.id,
      name: b.entity.name,
      label: b.label,
      geometry: b.geometry as unknown as MultiPolygon,
      when: formatDateRowRange(b.startDate, b.endDate),
      from: b.startDate ? yearSpan(fromDateRow(b.startDate)).from : null,
      to: b.endDate ? yearSpan(fromDateRow(b.endDate)).to : null,
      approximate: b.approximate,
      source: { title: b.sourceName, url: b.sourceUrl, locator: null },
      attribution: b.attribution,
      license: b.license.name,
    })),
  };
}

// --------------------------------------------------------------------------- family trees

export interface TreeMember {
  id: string;
  name: string;
  /** Only verified dates of birth and death. */
  life: string | null;
  href: string | null;
  offices: { name: string; when: string | null; ordinal: number | null }[];
}

export interface FamilyTree {
  realm: { name: string; slug: string; href: string | null };
  offices: {
    name: string;
    holders: {
      id: string;
      name: string;
      when: string | null;
      ordinal: number | null;
      certainty: string | null;
      href: string | null;
      sources: Evidence[];
    }[];
  }[];
  members: TreeMember[];
  links: {
    from: string;
    to: string;
    type: "PARENT_OF" | "SPOUSE_OF";
    certainty: string | null;
    sources: Evidence[];
  }[];
  layout: TreeLayout;
  /** How many people were left out because they may be living. */
  livingHidden: number;
}

/** Realms with at least one verified office holder. */
export async function listFamilyTrees(db: PrismaClient) {
  const realms = await db.entity.findMany({
    where: {
      deletedAt: null,
      officesJurisdiction: { some: { terms: { some: { claim: verified } } } },
    },
    orderBy: { name: "asc" },
    select: {
      slug: true,
      name: true,
      officesJurisdiction: {
        select: { name: true, _count: { select: { terms: { where: { claim: verified } } } } },
      },
    },
  });
  return realms.map((r) => ({
    slug: r.slug,
    name: r.name,
    offices: r.officesJurisdiction.filter((o) => o._count.terms > 0).map((o) => o.name),
    holders: r.officesJurisdiction.reduce((n, o) => n + o._count.terms, 0),
  }));
}

export async function getFamilyTree(db: PrismaClient, slug: string): Promise<FamilyTree | null> {
  const realm = await db.entity.findFirst({
    where: {
      slug,
      deletedAt: null,
      officesJurisdiction: { some: { terms: { some: { claim: verified } } } },
    },
    select: { id: true, name: true, slug: true, articlesPrimary: entityArticle },
  });
  if (!realm) return null;

  const [terms, kin] = await Promise.all([
    db.leadershipTerm.findMany({
      where: { claim: verified, person: { entity: { deletedAt: null } } },
      include: {
        startDate: true,
        endDate: true,
        office: { select: { id: true, name: true, jurisdictionId: true } },
        claim: { include: evidenceInclude },
      },
    }),
    db.royalRelationship.findMany({
      where: { claim: verified, type: { in: ["PARENT_OF", "SPOUSE_OF"] } },
      include: { claim: { include: evidenceInclude } },
      take: 10_000,
    }),
  ]);
  const holders = new Set(terms.filter((t) => t.office.jurisdictionId).map((t) => t.personId));
  const rulers = terms.filter((t) => t.office.jurisdictionId === realm.id);
  const neighbours = new Map<string, string[]>();
  for (const k of kin) {
    neighbours.set(k.fromId, [...(neighbours.get(k.fromId) ?? []), k.toId]);
    neighbours.set(k.toId, [...(neighbours.get(k.toId) ?? []), k.fromId]);
  }
  const candidates = [...new Set([...rulers.map((t) => t.personId), ...neighbours.keys()])];
  const people = new Map(
    (
      await db.historicalPerson.findMany({
        where: { entityId: { in: candidates }, entity: { deletedAt: null } },
        select: {
          entityId: true,
          isLiving: true,
          entity: {
            select: {
              name: true,
              startDate: { select: { year: true } },
              endDate: true,
              articlesPrimary: entityArticle,
              claims: {
                where: { ...verified, property: { in: LIFE }, dateId: { not: null } },
                include: { date: true },
              },
            },
          },
        },
      })
    ).map((p) => [p.entityId, p] as const),
  );
  const shown = (id: string) => {
    const p = people.get(id);
    return Boolean(p) && (holders.has(id) || !mayBeLiving(p!));
  };

  // Walk outwards from the office holders, never through someone who is not shown.
  const included = new Set<string>();
  const hidden = new Set<string>();
  const queue = rulers.map((t) => t.personId).filter(shown);
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (included.has(id)) continue;
    included.add(id);
    for (const next of neighbours.get(id) ?? []) {
      if (shown(next)) queue.push(next);
      else if (people.has(next)) hidden.add(next);
    }
  }

  const termLabel = (t: (typeof terms)[number]) => formatDateRowRange(t.startDate, t.endDate);
  const orderOf = (id: string) => {
    const p = people.get(id)!;
    const birth = p.entity.claims.find((c) => c.property === "P569")?.date;
    const reign = terms.find((t) => t.personId === id && t.startDate)?.startDate;
    const death = p.entity.claims.find((c) => c.property === "P570")?.date;
    const row = birth ?? reign ?? death;
    return row ? Number(row.sortKey) : null;
  };
  const members = [...included].map((id): TreeMember => {
    const p = people.get(id)!;
    const only = (property: string) => {
      const dates = p.entity.claims.filter((c) => c.property === property);
      return dates.length === 1 ? dates[0]!.date : null;
    };
    const [birth, death] = [only("P569"), only("P570")];
    return {
      id,
      name: p.entity.name,
      life: mayBeLiving(p)
        ? null
        : birth && death
          ? formatDateRowRange(birth, death)
          : birth
            ? `born ${formatDateRow(birth)}`
            : death
              ? `died ${formatDateRow(death)}`
              : null,
      href: hrefOf(p.entity.articlesPrimary),
      offices: terms
        .filter((t) => t.personId === id)
        .map((t) => ({ name: t.office.name, when: termLabel(t), ordinal: t.ordinal })),
    };
  });
  const links = kin
    .filter((k) => included.has(k.fromId) && included.has(k.toId))
    .map((k) => ({
      from: k.fromId,
      to: k.toId,
      type: k.type as "PARENT_OF" | "SPOUSE_OF",
      certainty: certaintyLabel[k.certainty] ?? null,
      sources: toEvidence(k.claim!.citations),
    }));

  const offices = new Map<string, FamilyTree["offices"][number]>();
  const byReign = [...rulers].sort(
    (a, b) =>
      (a.ordinal ?? Infinity) - (b.ordinal ?? Infinity) ||
      Number(a.startDate?.sortKey ?? a.endDate?.sortKey ?? Infinity) -
        Number(b.startDate?.sortKey ?? b.endDate?.sortKey ?? Infinity) ||
      0,
  );
  for (const t of byReign) {
    const p = people.get(t.personId);
    if (!p) continue;
    const office = offices.get(t.office.id) ?? { name: t.office.name, holders: [] };
    office.holders.push({
      id: t.personId,
      name: p.entity.name,
      when: termLabel(t),
      ordinal: t.ordinal,
      certainty: certaintyLabel[t.certainty] ?? null,
      href: hrefOf(p.entity.articlesPrimary),
      sources: toEvidence(t.claim!.citations),
    });
    offices.set(t.office.id, office);
  }

  return {
    realm: { name: realm.name, slug: realm.slug, href: hrefOf(realm.articlesPrimary) },
    offices: [...offices.values()],
    members,
    links,
    layout: layoutFamilyTree(
      members.map((m) => ({ id: m.id, order: orderOf(m.id) })),
      links.map((l): TreeLink => ({
        from: l.from,
        to: l.to,
        type: l.type,
        tentative: l.certainty !== null,
      })),
    ),
    livingHidden: hidden.size,
  };
}

/** What an article can link to: its subject's timeline, map position and family tree. */
export async function exploreLinks(db: PrismaClient, articleId: string) {
  const article = await db.article.findUnique({
    where: { id: articleId },
    select: { primaryEntity: { select: { id: true, slug: true, name: true, kind: true } } },
  });
  const subject = article?.primaryEntity;
  if (!subject) return null;
  const [timeline, placed, border, tree] = await Promise.all([
    subject.kind === "PERSON" ? null : getTimeline(db, { about: subject.slug }),
    db.historicalClaim.count({ where: { ...verified, property: "P625", entityId: subject.id } }),
    db.historicalBoundary.count({
      where: { entityId: subject.id, reviewStatus: "APPROVED", license: { publishable: true } },
    }),
    db.leadershipTerm.count({
      where: { claim: verified, office: { jurisdictionId: subject.id } },
    }),
  ]);
  return {
    name: subject.name,
    timeline: timeline && timeline.items.length > 0 ? `/timeline?about=${subject.slug}` : null,
    map: placed + border > 0 ? `/map?focus=${subject.id}` : null,
    familyTree: tree > 0 ? `/family-trees/${subject.slug}` : null,
    quiz: timeline && canQuiz(quizFactsFrom(timeline.items)) ? `/quiz?about=${subject.slug}` : null,
  };
}
