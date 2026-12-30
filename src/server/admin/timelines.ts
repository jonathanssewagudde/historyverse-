import "server-only";

import type {
  Certainty,
  EventType,
  KinshipType,
  OfficeType,
  Prisma,
  PrismaClient,
  VerificationStatus,
} from "@/generated/prisma/client";
import { hasPermission, type Permission, type Role } from "@/lib/auth/roles";
import { BoundaryError, parseBoundary } from "@/lib/geo/boundary";
import { chronologicalSortKey, parseDateInput, type HistoricalDate } from "@/lib/history/dates";
import { recordAudit } from "@/server/audit";
import { formatDateRow, formatDateRowRange } from "@/server/history/date-row";
import { slugify } from "@/server/sources/wikidata/mapper";

/**
 * The Timeline Manager: everything behind the public timeline, map and family trees. Researchers
 * add sourced facts, which start unverified; editors verify them against the source. Only then
 * do they become public (see src/server/history/evidence.ts).
 */

type Actor = { id: string; email?: string | null; role: Role };
type Tx = Prisma.TransactionClient;

export class TimelineAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimelineAdminError";
  }
}

export const TIMELINE_VIEWS = ["dates", "reigns", "family", "places", "borders"] as const;
export type TimelineView = (typeof TIMELINE_VIEWS)[number];

export const EVENT_TYPES = [
  "WAR",
  "BATTLE",
  "REVOLUTION",
  "INDEPENDENCE",
  "POLITICAL",
  "TREATY",
  "CORONATION",
  "SUCCESSION",
  "DISCOVERY",
  "INVENTION",
  "ARCHAEOLOGICAL",
  "ECONOMIC",
  "CULTURAL",
  "RELIGIOUS",
  "DISASTER",
  "MIGRATION",
  "EXPLORATION",
  "OTHER",
] as const satisfies readonly EventType[];
export const OFFICE_TYPES = [
  "MONARCH",
  "TRADITIONAL_RULER",
  "REGENT",
  "HEAD_OF_STATE",
  "HEAD_OF_GOVERNMENT",
  "PRIME_MINISTER",
  "GOVERNOR",
  "RELIGIOUS_LEADER",
  "MILITARY_LEADER",
  "OTHER",
] as const satisfies readonly OfficeType[];
export const CERTAINTIES = [
  "DOCUMENTED",
  "PROBABLE",
  "TRADITIONAL",
  "UNCERTAIN",
  "DISPUTED",
] as const satisfies readonly Certainty[];

const REALM_KINDS = [
  "KINGDOM",
  "EMPIRE",
  "HISTORICAL_STATE",
  "COUNTRY",
  "TERRITORY",
  "CIVILIZATION",
] as const;

function need(actor: Actor, permission: Permission, message: string) {
  if (!hasPermission(actor.role, permission)) throw new TimelineAdminError(message);
}
const oneOf = <T extends string>(list: readonly T[], value: string, message: string): T => {
  if (!(list as readonly string[]).includes(value)) throw new TimelineAdminError(message);
  return value as T;
};

function readDate(text: string, label: string): HistoricalDate | null {
  if (!text.trim()) return null;
  const date = parseDateInput(text);
  if (!date) {
    throw new TimelineAdminError(
      `${label} could not be read. Write it as precisely as the source does: 1884, c. 1500, 18 October 1884, 14th century, 500 BCE.`,
    );
  }
  return date;
}

async function saveDate(tx: Tx, date: HistoricalDate | null) {
  if (!date) return null;
  const row = await tx.historicalDate.create({
    data: {
      year: date.year,
      month: date.month ?? null,
      day: date.day ?? null,
      precision: date.precision.toUpperCase() as Prisma.HistoricalDateCreateInput["precision"],
      approximate: date.approximate ?? false,
      uncertain: date.uncertain ?? false,
      calendar: date.calendar === "julian" ? "JULIAN" : "GREGORIAN",
      sortKey: BigInt(chronologicalSortKey(date)),
    },
  });
  return row.id;
}

function checkOrder(start: HistoricalDate | null, end: HistoricalDate | null) {
  if (start && end && chronologicalSortKey(end) < chronologicalSortKey(start)) {
    throw new TimelineAdminError("The end is before the start.");
  }
}

export interface SourceInput {
  /** An existing source, or details of a new one. */
  sourceId: string;
  newTitle: string;
  newUrl: string;
  locator: string;
}

/** Every added fact needs a source: one already in the references, or a new one. */
async function resolveSource(tx: Tx, input: SourceInput) {
  const locator = input.locator.trim().slice(0, 300) || null;
  const title = input.newTitle.trim();
  if (title) {
    if (title.length < 3) throw new TimelineAdminError("Give the source's full title.");
    let url: string | null = null;
    if (input.newUrl.trim()) {
      try {
        const parsed = new URL(input.newUrl.trim());
        if (!/^https?:$/.test(parsed.protocol)) throw new Error("scheme");
        url = parsed.toString();
      } catch {
        throw new TimelineAdminError("The source's web address is not valid.");
      }
    }
    const source = await tx.source.create({
      data: { type: url ? "WEBSITE" : "BOOK", title: title.slice(0, 500), url },
    });
    return { sourceId: source.id, locator };
  }
  const source = input.sourceId
    ? await tx.source.findUnique({ where: { id: input.sourceId }, select: { id: true } })
    : null;
  if (!source) throw new TimelineAdminError("Choose the source that states this, or add one.");
  return { sourceId: source.id, locator };
}

async function createClaim(
  tx: Tx,
  input: {
    entityId: string;
    statement: string;
    property: string;
    value?: Prisma.InputJsonObject;
    dateId?: string | null;
    certainty: Certainty;
    source: { sourceId: string; locator: string | null };
  },
) {
  return tx.historicalClaim.create({
    data: {
      entityId: input.entityId,
      statement: input.statement,
      property: input.property,
      value: input.value,
      dateId: input.dateId ?? null,
      certainty: input.certainty,
      origin: "HUMAN",
      verification: "UNVERIFIED",
      citations: { create: { sourceId: input.source.sourceId, locator: input.source.locator } },
    },
  });
}

// ----------------------------------------------------------------------------------- adding

export interface EventInput {
  title: string;
  type: string;
  date: string;
  certainty: string;
  /** State or country whose story it belongs to (optional). */
  realmId: string;
  /** A place that has a position (optional): puts the event on the map. */
  locationId: string;
  source: SourceInput;
}

export async function addEvent(db: PrismaClient, actor: Actor, input: EventInput) {
  need(actor, "entity:edit", "You cannot add events.");
  const title = input.title.trim().replace(/\s+/g, " ");
  if (title.length < 5 || title.length > 200) {
    throw new TimelineAdminError("Describe the event in 5 to 200 characters.");
  }
  const type = oneOf(EVENT_TYPES, input.type, "Choose the kind of event.");
  const certainty = oneOf(CERTAINTIES, input.certainty, "Choose how certain it is.");
  const date = readDate(input.date, "The date");
  if (!date) throw new TimelineAdminError("Give the date, as precisely as the source does.");
  const id = await db.$transaction(async (tx) => {
    const source = await resolveSource(tx, input.source);
    const base = slugify(title, "event").slice(0, 80).replace(/-+$/, "");
    const taken = await tx.entity.count({ where: { kind: "EVENT", slug: { startsWith: base } } });
    const event = await tx.entity.create({
      data: {
        kind: "EVENT",
        name: title,
        slug: taken > 0 ? `${base}-${taken + 1}` : base,
        startDateId: await saveDate(tx, date),
        event: { create: { type, locationId: input.locationId || null } },
        ...(input.realmId
          ? { relationsFrom: { create: { toId: input.realmId, type: "RELATED_TO", certainty } } }
          : {}),
      },
    });
    await createClaim(tx, {
      entityId: event.id,
      statement: title,
      property: "event-date",
      dateId: await saveDate(tx, date),
      certainty,
      source,
    });
    return event.id;
  });
  await recordAudit({
    action: "timeline.event_added",
    actor,
    target: { type: "entity", id },
    metadata: { title },
  });
  return id;
}

export interface ReignInput {
  personId: string;
  officeId: string;
  start: string;
  end: string;
  ordinal: string;
  certainty: string;
  source: SourceInput;
}

export async function addReign(db: PrismaClient, actor: Actor, input: ReignInput) {
  need(actor, "entity:edit", "You cannot add reigns.");
  const certainty = oneOf(CERTAINTIES, input.certainty, "Choose how certain it is.");
  const start = readDate(input.start, "The start");
  const end = readDate(input.end, "The end");
  checkOrder(start, end);
  const ordinal = input.ordinal.trim();
  if (ordinal && !/^[1-9]\d{0,3}$/.test(ordinal)) {
    throw new TimelineAdminError("The number in the line of rulers must be a whole number.");
  }
  const [person, office] = await Promise.all([
    db.historicalPerson.findUnique({
      where: { entityId: input.personId },
      include: { entity: { select: { name: true } } },
    }),
    db.politicalOffice.findUnique({ where: { id: input.officeId } }),
  ]);
  if (!person) throw new TimelineAdminError("Choose the person.");
  if (!office) throw new TimelineAdminError("Choose the office.");
  const id = await db.$transaction(async (tx) => {
    const source = await resolveSource(tx, input.source);
    const startDateId = await saveDate(tx, start);
    const endDateId = await saveDate(tx, end);
    const rows = await tx.historicalDate.findMany({
      where: { id: { in: [startDateId, endDateId].filter((d): d is string => Boolean(d)) } },
    });
    const range = formatDateRowRange(
      rows.find((r) => r.id === startDateId) ?? null,
      rows.find((r) => r.id === endDateId) ?? null,
    );
    const claim = await createClaim(tx, {
      entityId: person.entityId,
      statement: `${person.entity.name}: ${office.name}${ordinal ? `, number ${ordinal}` : ""}${range ? ` (${range})` : ""}.`,
      property: "reign",
      certainty,
      source,
    });
    const term = await tx.leadershipTerm.create({
      data: {
        personId: person.entityId,
        officeId: office.id,
        startDateId,
        endDateId,
        ordinal: ordinal ? Number(ordinal) : null,
        certainty,
        claimId: claim.id,
      },
    });
    return term.id;
  });
  await recordAudit({
    action: "timeline.reign_added",
    actor,
    target: { type: "leadership_term", id },
  });
  return id;
}

export async function addFamilyLink(
  db: PrismaClient,
  actor: Actor,
  input: {
    fromId: string;
    toId: string;
    type: string;
    certainty: string;
    source: SourceInput;
  },
) {
  need(actor, "entity:edit", "You cannot add family links.");
  const type = oneOf(
    ["PARENT_OF", "SPOUSE_OF"] as const satisfies readonly KinshipType[],
    input.type,
    "Choose the relationship.",
  );
  const certainty = oneOf(CERTAINTIES, input.certainty, "Choose how certain it is.");
  if (input.fromId === input.toId) throw new TimelineAdminError("Choose two different people.");
  // Partners are stored once, whichever way round they were entered.
  const [fromId, toId] =
    type === "SPOUSE_OF" && input.fromId > input.toId
      ? [input.toId, input.fromId]
      : [input.fromId, input.toId];
  const people = await db.entity.findMany({
    where: { id: { in: [fromId, toId] }, kind: "PERSON", deletedAt: null },
    select: { id: true, name: true },
  });
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name;
  if (!nameOf(fromId) || !nameOf(toId)) throw new TimelineAdminError("Choose both people.");
  const existing = await db.royalRelationship.findUnique({
    where: { fromId_toId_type: { fromId, toId, type } },
    include: { claim: { select: { verification: true } } },
  });
  if (existing?.claim?.verification === "VERIFIED") {
    throw new TimelineAdminError("This link is already recorded and verified.");
  }
  const id = await db.$transaction(async (tx) => {
    const source = await resolveSource(tx, input.source);
    const claim = await createClaim(tx, {
      entityId: toId,
      statement:
        type === "PARENT_OF"
          ? `${nameOf(fromId)} is a parent of ${nameOf(toId)}.`
          : `${nameOf(fromId)} and ${nameOf(toId)} are spouses.`,
      property: "family-link",
      certainty,
      source,
    });
    // An imported link that nobody verified gets the better-sourced claim instead.
    const link = await tx.royalRelationship.upsert({
      where: { fromId_toId_type: { fromId, toId, type } },
      create: { fromId, toId, type, certainty, claimId: claim.id },
      update: { certainty, claimId: claim.id },
    });
    return link.id;
  });
  await recordAudit({
    action: "timeline.family_link_added",
    actor,
    target: { type: "royal_relationship", id },
  });
  return id;
}

/** Say which state an office belongs to. Without this its holders are on no family tree. */
export async function setOffice(
  db: PrismaClient,
  actor: Actor,
  input: { officeId: string; realmId: string; type: string },
) {
  need(actor, "claim:verify", "Only editors assign offices.");
  const type = oneOf(OFFICE_TYPES, input.type, "Choose the kind of office.");
  const office = await db.politicalOffice.findUnique({ where: { id: input.officeId } });
  if (!office) throw new TimelineAdminError("Office not found.");
  if (input.realmId) {
    const realm = await db.entity.findFirst({
      where: { id: input.realmId, kind: { in: [...REALM_KINDS] }, deletedAt: null },
    });
    if (!realm) throw new TimelineAdminError("Choose a state or country.");
  }
  await db.politicalOffice.update({
    where: { id: office.id },
    data: { jurisdictionId: input.realmId || null, type },
  });
  await recordAudit({
    action: "timeline.office_assigned",
    actor,
    target: { type: "political_office", id: office.id },
    metadata: { realmId: input.realmId || null, type },
  });
}

export async function addPosition(
  db: PrismaClient,
  actor: Actor,
  input: {
    entityId: string;
    latitude: string;
    longitude: string;
    certainty: string;
    source: SourceInput;
  },
) {
  need(actor, "entity:edit", "You cannot add positions.");
  const certainty = oneOf(CERTAINTIES, input.certainty, "Choose how certain it is.");
  const read = (text: string, max: number, name: string) => {
    const n = Number(text.trim());
    if (!text.trim() || !Number.isFinite(n) || Math.abs(n) > max) {
      throw new TimelineAdminError(
        `${name} must be a number of degrees between -${max} and ${max}.`,
      );
    }
    return n;
  };
  const latitude = read(input.latitude, 90, "Latitude");
  const longitude = read(input.longitude, 180, "Longitude");
  const entity = await db.entity.findFirst({
    where: { id: input.entityId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!entity) throw new TimelineAdminError("Choose the place or state.");
  const claimId = await db.$transaction(async (tx) => {
    const source = await resolveSource(tx, input.source);
    const claim = await createClaim(tx, {
      entityId: entity.id,
      statement: `${entity.name}: coordinate location is ${latitude.toFixed(4)}, ${longitude.toFixed(4)}.`,
      property: "P625",
      value: { type: "coordinate", latitude, longitude },
      certainty,
      source,
    });
    return claim.id;
  });
  await recordAudit({
    action: "timeline.position_added",
    actor,
    target: { type: "claim", id: claimId },
    metadata: { entityId: entity.id },
  });
  return claimId;
}

// ---------------------------------------------------------------------------------- borders

export async function addBoundary(
  db: PrismaClient,
  actor: Actor,
  input: {
    entityId: string;
    label: string;
    file: string;
    start: string;
    end: string;
    sourceName: string;
    sourceUrl: string;
    attribution: string;
    licenseId: string;
    approximate: boolean;
  },
) {
  need(actor, "entity:edit", "You cannot add borders.");
  const text = (value: string, label: string, max = 300) => {
    const v = value.trim();
    if (v.length < 3) throw new TimelineAdminError(`${label} is missing.`);
    return v.slice(0, max);
  };
  const label = text(input.label, "A short description of what the outline shows");
  const sourceName = text(input.sourceName, "The name of the dataset or atlas");
  const attribution = text(input.attribution, "The attribution");
  let sourceUrl: string | null = null;
  if (input.sourceUrl.trim()) {
    try {
      const url = new URL(input.sourceUrl.trim());
      if (!/^https?:$/.test(url.protocol)) throw new Error("scheme");
      sourceUrl = url.toString();
    } catch {
      throw new TimelineAdminError("The source's web address is not valid.");
    }
  }
  const start = readDate(input.start, "The start");
  const end = readDate(input.end, "The end");
  checkOrder(start, end);
  if (!start && !end) {
    throw new TimelineAdminError("Say what time the outline shows: a start, an end or both.");
  }
  const [entity, license] = await Promise.all([
    db.entity.findFirst({
      where: { id: input.entityId, kind: { in: [...REALM_KINDS] }, deletedAt: null },
    }),
    db.mediaLicense.findUnique({ where: { id: input.licenseId } }),
  ]);
  if (!entity) throw new TimelineAdminError("Choose the state the outline belongs to.");
  if (!license) throw new TimelineAdminError("Choose the licence of the dataset.");
  if (!license.publishable) {
    throw new TimelineAdminError(`The licence “${license.name}” does not allow publication.`);
  }
  let geometry;
  try {
    geometry = parseBoundary(input.file);
  } catch (error) {
    if (error instanceof BoundaryError) throw new TimelineAdminError(error.message);
    throw error;
  }
  const id = await db.$transaction(async (tx) => {
    const row = await tx.historicalBoundary.create({
      data: {
        entityId: entity.id,
        label,
        geometry: geometry as unknown as Prisma.InputJsonObject,
        startDateId: await saveDate(tx, start),
        endDateId: await saveDate(tx, end),
        sourceName,
        sourceUrl,
        attribution,
        licenseId: license.id,
        approximate: input.approximate,
        createdById: actor.id,
      },
    });
    return row.id;
  });
  await recordAudit({
    action: "map.border_added",
    actor,
    target: { type: "historical_boundary", id },
    metadata: { entityId: entity.id, sourceName, license: license.code },
  });
  return id;
}

export async function reviewBoundary(
  db: PrismaClient,
  actor: Actor,
  id: string,
  decision: "APPROVED" | "REJECTED",
) {
  need(actor, "claim:verify", "Only editors approve borders.");
  const row = await db.historicalBoundary.findUnique({ where: { id }, include: { license: true } });
  if (!row) throw new TimelineAdminError("Border not found.");
  if (decision === "APPROVED" && !row.license.publishable) {
    throw new TimelineAdminError(`The licence “${row.license.name}” does not allow publication.`);
  }
  await db.historicalBoundary.update({
    where: { id },
    data: { reviewStatus: decision, reviewedById: actor.id, reviewedAt: new Date() },
  });
  await recordAudit({
    action: `map.border_${decision.toLowerCase()}`,
    actor,
    target: { type: "historical_boundary", id },
  });
}

// ---------------------------------------------------------------------------------- viewing

const PAGE = 100;
const claimInclude = {
  date: true,
  entity: { select: { id: true, name: true, kind: true } },
  article: { select: { id: true, title: true, status: true } },
  citations: { include: { source: { select: { title: true, url: true } } } },
} satisfies Prisma.HistoricalClaimInclude;
type ClaimRow = Prisma.HistoricalClaimGetPayload<{ include: typeof claimInclude }>;

const toFact = (c: ClaimRow) => ({
  claimId: c.id,
  statement: c.statement,
  when: formatDateRow(c.date),
  certainty: c.certainty as string,
  verification: c.verification as string,
  origin: c.origin as string,
  disputed: c.disputeGroup !== null,
  entity: c.entity ? { id: c.entity.id, name: c.entity.name } : null,
  article: c.article,
  sources: c.citations.map((ct) => ({
    title: ct.source.title,
    url: ct.source.url,
    locator: ct.locator,
  })),
});
export type FactRow = ReturnType<typeof toFact>;

export type FactFilter = "UNVERIFIED" | "VERIFIED" | "REJECTED";

/** Facts of one kind for the manager, plus counts for its filter. */
export async function listFacts(
  db: PrismaClient,
  view: Exclude<TimelineView, "borders">,
  status: FactFilter,
  q = "",
) {
  const term = q.trim().slice(0, 100);
  const base: Prisma.HistoricalClaimWhereInput = {
    ...(view === "dates"
      ? {
          dateId: { not: null },
          property: { in: ["P569", "P570", "P571", "P576", "P585", "event-date", "key-date"] },
        }
      : view === "reigns"
        ? { leadershipTerms: { some: {} } }
        : view === "family"
          ? { royalRelations: { some: {} } }
          : { property: "P625" }),
    ...(term ? { statement: { contains: term, mode: "insensitive" } } : {}),
  };
  const [rows, counts] = await Promise.all([
    db.historicalClaim.findMany({
      where: { ...base, verification: status },
      include: claimInclude,
      orderBy: view === "dates" ? { date: { sortKey: "asc" } } : { statement: "asc" },
      take: PAGE,
    }),
    db.historicalClaim.groupBy({ by: ["verification"], where: base, _count: true }),
  ]);
  const count = (v: VerificationStatus) => counts.find((c) => c.verification === v)?._count ?? 0;
  return {
    rows: rows.map(toFact),
    counts: {
      UNVERIFIED: count("UNVERIFIED"),
      VERIFIED: count("VERIFIED"),
      REJECTED: count("REJECTED"),
    },
    more: count(status as VerificationStatus) > rows.length,
  };
}

export async function listOffices(db: PrismaClient) {
  const offices = await db.politicalOffice.findMany({
    orderBy: { name: "asc" },
    include: {
      jurisdiction: { select: { id: true, name: true } },
      _count: { select: { terms: true } },
    },
  });
  return offices.map((o) => ({
    id: o.id,
    name: o.name,
    type: o.type as string,
    realm: o.jurisdiction,
    holders: o._count.terms,
  }));
}

export async function listBoundaries(db: PrismaClient) {
  const rows = await db.historicalBoundary.findMany({
    orderBy: { createdAt: "desc" },
    take: PAGE,
    include: {
      startDate: true,
      endDate: true,
      entity: { select: { id: true, name: true } },
      license: { select: { name: true } },
      reviewedBy: { select: { name: true } },
    },
  });
  return rows.map((b) => ({
    id: b.id,
    entity: b.entity,
    label: b.label,
    when: formatDateRowRange(b.startDate, b.endDate),
    sourceName: b.sourceName,
    sourceUrl: b.sourceUrl,
    attribution: b.attribution,
    license: b.license.name,
    approximate: b.approximate,
    status: b.reviewStatus as string,
    reviewedBy: b.reviewedBy?.name ?? null,
  }));
}

/** Choices for the forms. */
export async function timelineOptions(db: PrismaClient) {
  const names = { select: { id: true, name: true }, orderBy: { name: "asc" as const }, take: 1000 };
  const [people, realms, places, sources, licenses] = await Promise.all([
    db.entity.findMany({ ...names, where: { kind: "PERSON", deletedAt: null } }),
    db.entity.findMany({ ...names, where: { kind: { in: [...REALM_KINDS] }, deletedAt: null } }),
    db.entity.findMany({ ...names, where: { kind: "LOCATION", deletedAt: null } }),
    db.source.findMany({
      select: { id: true, title: true },
      orderBy: { title: "asc" },
      take: 1000,
    }),
    db.mediaLicense.findMany({
      where: { publishable: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return { people, realms, places, sources, licenses };
}
export type TimelineOptions = Awaited<ReturnType<typeof timelineOptions>>;
