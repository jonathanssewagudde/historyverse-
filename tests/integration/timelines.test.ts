import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/roles";
import { licenses } from "../../prisma/seed";
import { decideClaim } from "@/server/admin/entities";
import {
  addBoundary,
  addEvent,
  addFamilyLink,
  addPosition,
  addReign,
  listFacts,
  reviewBoundary,
  setOffice,
  timelineOptions,
} from "@/server/admin/timelines";
import { getDb } from "@/server/db/client";
import {
  exploreLinks,
  getFamilyTree,
  getMap,
  getTimeline,
  listFamilyTrees,
} from "@/server/history/evidence";
import { importFromWikidata, type ImportDeps } from "@/server/ingestion/wikidata-import";
import type { WbEntity } from "@/server/sources/wikidata/types";

/**
 * The public timeline, map and family trees, from real Wikidata records (fixtures). The point of
 * most of these tests is what must NOT appear: anything unverified, unsourced or about people who
 * may be living.
 */
type TestActor = { id: string; email: string; role: Role };
const editor: TestActor = { id: "tl-editor", email: "e@tl.invalid", role: "EDITOR" };
const researcher: TestActor = { id: "tl-res", email: "r@tl.invalid", role: "RESEARCHER" };
const deps: Pick<ImportDeps, "wikidata"> = {
  wikidata: {
    async getEntity(qid) {
      return (
        JSON.parse(readFileSync(`tests/fixtures/wikidata/${qid}.json`, "utf8")) as {
          entities: Record<string, WbEntity>;
        }
      ).entities[qid]!;
    },
    async getLabels(qids) {
      const known: Record<string, string> = { Q938484: "Kabaka of Buganda", Q12097: "king" };
      return new Map(qids.filter((q) => known[q]).map((q) => [q, known[q]!]));
    },
    async sparql() {
      return [];
    },
  },
};

let db: PrismaClient;
let buganda: string;
let muteesa: string;
let mwanga: string;
let kampala: string;
let sourceId: string;
const byBook = (locator = "p. 1") => ({ sourceId, newTitle: "", newUrl: "", locator });
const claim = (entityId: string, property: string) =>
  db.historicalClaim.findFirstOrThrow({ where: { entityId, property }, orderBy: { id: "asc" } });
const verifyAll = async (entityId: string, property: string) => {
  for (const c of await db.historicalClaim.findMany({ where: { entityId, property } }))
    await decideClaim(db, editor, c.id, "VERIFIED");
};
const titles = async (about?: string) =>
  (await getTimeline(db, { about })).items.map((i) => i.title);

beforeAll(async () => {
  db = getDb();
  for (const license of licenses) await db.mediaLicense.create({ data: license });
  for (const a of [editor, researcher])
    await db.user.create({ data: { id: a.id, name: a.id, email: a.email, role: a.role } });
  await importFromWikidata(
    { db, ...deps },
    {
      seeds: [
        { qid: "Q1036" },
        { qid: "Q473748", kind: "KINGDOM" },
        { qid: "Q3894" },
        { qid: "Q889311" },
        { qid: "Q707775" },
      ],
    },
  );
  const idOf = async (qid: string) =>
    (await db.entity.findUniqueOrThrow({ where: { wikidataId: qid } })).id;
  [buganda, kampala, muteesa, mwanga] = (await Promise.all(
    ["Q473748", "Q3894", "Q889311", "Q707775"].map(idOf),
  )) as [string, string, string, string];
  sourceId = (await db.source.create({ data: { type: "BOOK", title: "A History of Buganda" } })).id;
});
afterAll(() => db.$disconnect());

describe("nothing unverified is public", () => {
  it("shows no imported fact before an editor has checked it", async () => {
    expect(await db.historicalClaim.count()).toBeGreaterThan(40);
    expect((await getTimeline(db)).items).toEqual([]);
    expect(await getMap(db)).toEqual({ places: [], borders: [] });
    expect(await listFamilyTrees(db)).toEqual([]);
    expect(await getFamilyTree(db, "buganda")).toBeNull();
  });

  it("links reigns and family links to the claims that state them, dates included", async () => {
    const link = await db.royalRelationship.findFirstOrThrow({
      where: { fromId: muteesa, toId: mwanga, type: "PARENT_OF" },
    });
    expect(link.claimId).not.toBeNull();
    const reign = await db.leadershipTerm.findFirstOrThrow({
      where: { personId: mwanga },
      include: { claim: true },
    });
    expect(reign.claim!.statement).toMatch(
      /^Mwanga II.*: position held is Kabaka of Buganda \(18 October 1884 – .*\)\.$/,
    );
  });
});

describe("timeline", () => {
  it("joins a verified birth and death into one life, with its source", async () => {
    await decideClaim(db, editor, (await claim(muteesa, "P569")).id, "VERIFIED");
    let { items } = await getTimeline(db);
    expect(items.map((i) => i.title)).toEqual(["Muteesa I born"]);
    await decideClaim(db, editor, (await claim(muteesa, "P570")).id, "VERIFIED", "DOCUMENTED");
    ({ items } = await getTimeline(db));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "life", title: "Muteesa I", certainty: "probable" });
    // One line for the one source both dates come from, without Wikidata's internal ids.
    expect(items[0]!.sources).toEqual([
      expect.objectContaining({ title: expect.stringContaining("Q889311"), locator: null }),
    ]);
    await decideClaim(db, editor, (await claim(muteesa, "P570")).id, "REJECTED");
    expect(await titles()).toEqual(["Muteesa I born"]);
  });

  it("shows several verified dates for one thing side by side, as disagreement", async () => {
    const first = await claim(buganda, "P571");
    await decideClaim(db, editor, first.id, "VERIFIED");
    const date = await db.historicalDate.create({
      data: { year: 1300, precision: "CENTURY", sortKey: 12010101n },
    });
    const other = await db.historicalClaim.create({
      data: {
        entityId: buganda,
        statement: "Buganda: inception is 13th century.",
        property: "P571",
        dateId: date.id,
        citations: { create: { sourceId } },
      },
    });
    await decideClaim(db, editor, other.id, "VERIFIED");
    const shown = (await getTimeline(db, { kinds: ["state"] })).items;
    expect(shown.map((i) => [i.title, i.when, i.certainty])).toEqual([
      ["Buganda established", "13th century", "sources disagree"],
      ["Buganda established", expect.stringContaining("1420"), "sources disagree"],
    ]);
    await db.historicalClaim.delete({ where: { id: other.id } });
  });

  it("never shows the birth of someone who may be living", async () => {
    const person = await db.entity.create({
      data: {
        kind: "PERSON",
        name: "Living Relative",
        slug: "living-relative",
        person: { create: {} },
      },
    });
    const date = await db.historicalDate.create({
      data: { year: 2001, precision: "YEAR", sortKey: 20010101n },
    });
    const birth = await db.historicalClaim.create({
      data: {
        entityId: person.id,
        statement: "Living Relative: date of birth is 2001.",
        property: "P569",
        dateId: date.id,
        citations: { create: { sourceId } },
      },
    });
    await decideClaim(db, editor, birth.id, "VERIFIED");
    expect(await titles()).not.toContain("Living Relative born");
    await db.entity.delete({ where: { id: person.id } });
  });

  it("adds a sourced event that waits for an editor, then appears for its state", async () => {
    const event = {
      title: "Henry M. Stanley visits Kabaka Muteesa I",
      type: "EXPLORATION",
      date: "1875",
      certainty: "DOCUMENTED",
      realmId: buganda,
      locationId: kampala,
      source: byBook("Long-Distance Trade"),
    };
    await expect(addEvent(db, researcher, { ...event, date: "around then" })).rejects.toThrow(
      /could not be read/,
    );
    await expect(
      addEvent(db, researcher, { ...event, source: { ...byBook(), sourceId: "" } }),
    ).rejects.toThrow(/Choose the source/);
    expect(await db.entity.count({ where: { kind: "EVENT" } })).toBe(0);
    const id = await addEvent(db, researcher, event);
    expect(await titles("buganda")).not.toContain(event.title);
    await expect(
      decideClaim(db, researcher, (await claim(id, "event-date")).id, "VERIFIED"),
    ).rejects.toThrow(/Only editors/);
    await decideClaim(db, editor, (await claim(id, "event-date")).id, "VERIFIED");
    const found = (await getTimeline(db, { about: "buganda" })).items.find(
      (i) => i.title === event.title,
    );
    expect(found).toMatchObject({
      kind: "event",
      when: "1875",
      certainty: null,
      sources: [{ title: "A History of Buganda", locator: "Long-Distance Trade" }],
    });
    expect((await getTimeline(db, { about: "no-such-place" })).items).toEqual([]);
  });
});

describe("rulers and family trees", () => {
  it("lists a realm once its office is assigned and a holder is verified", async () => {
    await verifyAll(mwanga, "P39");
    expect(await listFamilyTrees(db)).toEqual([]);
    const office = await db.politicalOffice.findFirstOrThrow({
      where: { name: "Kabaka of Buganda" },
    });
    await expect(
      setOffice(db, researcher, { officeId: office.id, realmId: buganda, type: "MONARCH" }),
    ).rejects.toThrow(/Only editors/);
    await setOffice(db, editor, { officeId: office.id, realmId: buganda, type: "MONARCH" });
    expect(await listFamilyTrees(db)).toEqual([
      { slug: "buganda", name: "Buganda", offices: ["Kabaka of Buganda"], holders: 1 },
    ]);
    const tree = (await getFamilyTree(db, "buganda"))!;
    // The father is imported but the link is not verified yet, so he is not drawn.
    expect(tree.members.map((m) => m.name)).toEqual(["Mwanga II"]);
    expect(tree.offices[0]!.holders[0]!.when).toMatch(/^18 October 1884/);
  });

  it("accepts either side's statement of a family link as its evidence", async () => {
    // Wikidata says it twice: on the son (father) and on the father (child).
    const onFather = await db.historicalClaim.findFirstOrThrow({
      where: { entityId: muteesa, property: "P40", value: { path: ["id"], equals: "Q707775" } },
    });
    const onSon = await claim(mwanga, "P22");
    await db.royalRelationship.updateMany({
      where: { fromId: muteesa, toId: mwanga },
      data: { claimId: onSon.id },
    });
    await decideClaim(db, editor, onFather.id, "VERIFIED", "DOCUMENTED");
    const tree = (await getFamilyTree(db, "buganda"))!;
    expect(tree.links).toEqual([
      expect.objectContaining({ from: muteesa, to: mwanga, type: "PARENT_OF", certainty: null }),
    ]);
    expect(tree.layout.groups).toHaveLength(1);
    expect(tree.members.find((m) => m.id === muteesa)!.life).toMatch(/^born 1837/);
  });

  it("adds a reign and a family link from a book, checked like everything else", async () => {
    const office = await db.politicalOffice.findFirstOrThrow({
      where: { name: "Kabaka of Buganda" },
    });
    const reign = {
      personId: muteesa,
      officeId: office.id,
      start: "1856",
      end: "Oct 1884",
      ordinal: "30",
      certainty: "DOCUMENTED",
      source: byBook("p. 12"),
    };
    await expect(addReign(db, researcher, { ...reign, end: "1800" })).rejects.toThrow(
      /end is before the start/,
    );
    const id = await addReign(db, researcher, reign);
    const term = await db.leadershipTerm.findUniqueOrThrow({
      where: { id },
      include: { claim: true },
    });
    expect(term.claim!.statement).toBe(
      "Muteesa I: Kabaka of Buganda, number 30 (1856 – October 1884).",
    );
    expect((await getFamilyTree(db, "buganda"))!.offices[0]!.holders).toHaveLength(1);
    await decideClaim(db, editor, term.claimId!, "VERIFIED");
    const holders = (await getFamilyTree(db, "buganda"))!.offices[0]!.holders;
    expect(holders.map((h) => [h.ordinal, h.name])).toEqual([
      [30, "Muteesa I"],
      [null, "Mwanga II"],
    ]);

    await expect(
      addFamilyLink(db, researcher, {
        fromId: muteesa,
        toId: mwanga,
        type: "PARENT_OF",
        certainty: "DOCUMENTED",
        source: byBook(),
      }),
    ).rejects.toThrow(/already recorded and verified/);
  });

  it("hides relatives who may be living unless they hold an assigned, verified office", async () => {
    const child = await db.entity.create({
      data: {
        kind: "PERSON",
        name: "Young Descendant",
        slug: "young-descendant",
        person: { create: { isLiving: true } },
      },
    });
    await addFamilyLink(db, researcher, {
      fromId: mwanga,
      toId: child.id,
      type: "PARENT_OF",
      certainty: "DOCUMENTED",
      source: byBook(),
    });
    await decideClaim(db, editor, (await claim(child.id, "family-link")).id, "VERIFIED");
    let tree = (await getFamilyTree(db, "buganda"))!;
    expect(tree.members.map((m) => m.name)).not.toContain("Young Descendant");
    expect(JSON.stringify(tree)).not.toContain(child.id);
    expect(tree.livingHidden).toBe(1);

    // A generic position does not make someone a public figure; an assigned office does.
    const office = await db.politicalOffice.create({
      data: { name: "ambassador", slug: "ambassador", type: "OTHER" },
    });
    const termId = await addReign(db, researcher, {
      personId: child.id,
      officeId: office.id,
      start: "2020",
      end: "",
      ordinal: "",
      certainty: "DOCUMENTED",
      source: byBook(),
    });
    const { claimId } = await db.leadershipTerm.findUniqueOrThrow({ where: { id: termId } });
    await decideClaim(db, editor, claimId!, "VERIFIED");
    expect((await getFamilyTree(db, "buganda"))!.livingHidden).toBe(1);
    expect(await titles()).not.toContain("Young Descendant, ambassador");
    await setOffice(db, editor, { officeId: office.id, realmId: buganda, type: "OTHER" });
    tree = (await getFamilyTree(db, "buganda"))!;
    expect(tree.members.find((m) => m.name === "Young Descendant")).toMatchObject({ life: null });
    expect(tree.livingHidden).toBe(0);
    await db.entity.delete({ where: { id: child.id } });
  });
});

describe("map", () => {
  it("places verified positions, with verified dates and events there", async () => {
    await verifyAll(kampala, "P625");
    await verifyAll(buganda, "P625");
    const { places } = await getMap(db);
    expect(places.map((p) => [p.name, p.kind, p.from]).sort()).toEqual([
      ["Buganda", "state", 1420],
      ["Henry M. Stanley visits Kabaka Muteesa I", "event", 1875],
      ["Kampala", "place", null],
    ]);
    expect(places.every((p) => p.sources.length > 0)).toBe(true);
  });

  it("checks positions typed by hand", async () => {
    const input = {
      entityId: muteesa,
      latitude: "0.35",
      longitude: "32.55",
      certainty: "UNCERTAIN",
      source: byBook(),
    };
    await expect(addPosition(db, researcher, { ...input, latitude: "95" })).rejects.toThrow(
      /Latitude must be/,
    );
    await expect(addPosition(db, researcher, { ...input, longitude: "" })).rejects.toThrow(
      /Longitude must be/,
    );
  });

  it("draws borders only from a licensed, dated file that an editor approved", async () => {
    const [pd, nc] = await Promise.all(
      ["PD", "CC-BY-NC-4.0"].map((code) => db.mediaLicense.findUniqueOrThrow({ where: { code } })),
    );
    const square = [
      [31, 0],
      [33, 0],
      [33, 1],
      [31, 1],
      [31, 0],
    ];
    const border = {
      entityId: buganda,
      label: "Test extent",
      file: JSON.stringify({ type: "Polygon", coordinates: [square] }),
      start: "c. 1880",
      end: "1893",
      sourceName: "Test atlas",
      sourceUrl: "https://example.org/atlas",
      attribution: "Test atlas, plate 3",
      licenseId: pd!.id,
      approximate: true,
    };
    await expect(addBoundary(db, researcher, { ...border, licenseId: nc!.id })).rejects.toThrow(
      /does not allow publication/,
    );
    await expect(addBoundary(db, researcher, { ...border, start: "", end: "" })).rejects.toThrow(
      /what time the outline shows/,
    );
    await expect(addBoundary(db, researcher, { ...border, sourceName: "" })).rejects.toThrow(
      /name of the dataset/,
    );
    await expect(addBoundary(db, researcher, { ...border, file: "{}" })).rejects.toThrow(
      /Only areas/,
    );
    const id = await addBoundary(db, researcher, border);
    expect((await getMap(db)).borders).toEqual([]);
    await expect(reviewBoundary(db, researcher, id, "APPROVED")).rejects.toThrow(/Only editors/);
    await reviewBoundary(db, editor, id, "APPROVED");
    expect((await getMap(db)).borders).toEqual([
      expect.objectContaining({
        name: "Buganda",
        from: 1880,
        to: 1893,
        approximate: true,
        when: "c. 1880 – 1893",
        attribution: "Test atlas, plate 3",
        license: "Public domain",
      }),
    ]);
    // A licence that later turns out not to allow publication takes the border off the map.
    await db.mediaLicense.update({ where: { id: pd!.id }, data: { publishable: false } });
    expect((await getMap(db)).borders).toEqual([]);
    await db.mediaLicense.update({ where: { id: pd!.id }, data: { publishable: true } });
    await reviewBoundary(db, editor, id, "REJECTED");
    expect((await getMap(db)).borders).toEqual([]);
  });
});

describe("the manager and articles", () => {
  it("lists what is left to check, by kind", async () => {
    const dates = await listFacts(db, "dates", "UNVERIFIED");
    expect(dates.rows.length).toBe(dates.counts.UNVERIFIED);
    expect(dates.rows.every((r) => r.when !== null && r.sources.length > 0)).toBe(true);
    const family = await listFacts(db, "family", "VERIFIED", "muteesa");
    expect(family.rows.length).toBeGreaterThan(0);
    const options = await timelineOptions(db);
    expect(options.realms.map((r) => r.name)).toEqual(["Buganda", "Uganda"]);
    expect(options.licenses.map((l) => l.name)).not.toContain("CC BY-NC 4.0");
  });

  it("links an article to its subject's timeline, map and family tree", async () => {
    const article = await db.article.create({
      data: { slug: "buganda", title: "Buganda", template: "KINGDOM", primaryEntityId: buganda },
    });
    expect(await exploreLinks(db, article.id)).toEqual({
      name: "Buganda",
      timeline: "/timeline?about=buganda",
      map: `/map?focus=${buganda}`,
      familyTree: "/family-trees/buganda",
      quiz: null, // too few verified dates
    });
  });
});
