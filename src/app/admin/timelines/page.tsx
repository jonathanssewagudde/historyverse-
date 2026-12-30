import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AccessDenied } from "@/components/admin/access-denied";
import { ImportEntityForm } from "@/components/admin/entity-forms";
import {
  BorderDecision,
  BorderForm,
  EventForm,
  FactDecision,
  FamilyForm,
  OfficeForm,
  PositionForm,
  ReignForm,
  TimelineNotices,
} from "@/components/admin/timeline-forms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasPermission } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import {
  CERTAINTIES,
  EVENT_TYPES,
  listBoundaries,
  listFacts,
  listOffices,
  OFFICE_TYPES,
  TIMELINE_VIEWS,
  timelineOptions,
  type FactFilter,
  type FactRow,
  type TimelineView,
} from "@/server/admin/timelines";
import { authorize } from "@/server/auth/session";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Timeline Manager" };

const VIEWS: Record<TimelineView, { title: string; help: string }> = {
  dates: {
    title: "Dates",
    help: "Births, deaths, foundings, events and the key dates of articles. Verified dates are on the public timeline.",
  },
  reigns: {
    title: "Reigns",
    help: "Who held which office, and when. Assign each office to its state so its holders appear on that state's family tree.",
  },
  family: {
    title: "Family",
    help: "Parents and spouses. Living relatives are never shown to readers, even when verified, unless they hold a verified public office.",
  },
  places: {
    title: "Places",
    help: "Positions of places and states. Verified positions are on the public map.",
  },
  borders: {
    title: "Borders",
    help: "Outlines of states from a named, licensed dataset. Nothing here is drawn by hand or guessed.",
  },
};
const STATUS: Record<FactFilter, string> = {
  UNVERIFIED: "To check",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
};

export default function TimelinesPage({ searchParams }: PageProps<"/admin/timelines">) {
  return (
    <Suspense
      fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
    >
      <Timelines searchParams={searchParams} />
    </Suspense>
  );
}

const pill = (active: boolean) =>
  cn(
    "rounded-full border px-4 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "border-lime bg-lime text-lime-foreground" : "hover:border-primary",
  );

async function Timelines({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await authorize("entity:edit", "/admin/timelines");
  if (!auth.allowed) return <AccessDenied role={auth.user.role} />;
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const view = TIMELINE_VIEWS.find((v) => v === one("view")) ?? "dates";
  const status =
    (["UNVERIFIED", "VERIFIED", "REJECTED"] as const).find((s) => s === one("status")) ??
    "UNVERIFIED";
  const q = one("q");
  const canVerify = hasPermission(auth.user.role, "claim:verify");
  const db = getDb();
  const [options, facts, offices, borders] = await Promise.all([
    timelineOptions(db),
    view === "borders" ? null : listFacts(db, view, status, q),
    view === "reigns" ? listOffices(db) : [],
    view === "borders" ? listBoundaries(db) : [],
  ]);
  const sources = options.sources.map((s) => ({ id: s.id, name: s.title }));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <section className="rounded-3xl border bg-card p-6 sm:p-8">
        <p className="font-mono text-xs text-muted-foreground">ai studio · timelines</p>
        <h1 className="mt-2 text-4xl font-extrabold">Timeline Manager</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          The facts behind the public timeline, map and family trees. Imported and added facts are
          leads. Readers see one only after an editor has checked it against its source.
        </p>
        <nav aria-label="Kinds of facts" className="mt-5 flex flex-wrap gap-2">
          {TIMELINE_VIEWS.map((v) => (
            <Link
              key={v}
              href={`/admin/timelines?view=${v}` as Route}
              aria-current={v === view ? "page" : undefined}
              className={pill(v === view)}
            >
              {VIEWS[v].title}
            </Link>
          ))}
        </nav>
      </section>

      <section aria-labelledby="view-title" className="space-y-4 rounded-3xl border bg-card p-6">
        <div>
          <h2 id="view-title" className="text-2xl font-bold">
            {VIEWS[view].title}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{VIEWS[view].help}</p>
        </div>
        <TimelineNotices>
          {view === "dates" && (
            <EventForm
              types={EVENT_TYPES}
              certainties={CERTAINTIES}
              realms={options.realms}
              places={options.places}
              sources={sources}
            />
          )}
          {view === "reigns" && (
            <ReignForm
              people={options.people}
              offices={offices.map((o) => ({
                id: o.id,
                name: o.realm ? `${o.name} (${o.realm.name})` : o.name,
              }))}
              certainties={CERTAINTIES}
              sources={sources}
            />
          )}
          {view === "family" && (
            <FamilyForm people={options.people} certainties={CERTAINTIES} sources={sources} />
          )}
          {view === "places" && (
            <>
              <PositionForm
                subjects={[...options.places, ...options.realms]}
                certainties={CERTAINTIES}
                sources={sources}
              />
              <div className="rounded-2xl border p-4">
                <p className="mb-3 text-sm font-semibold">Import a place with its position</p>
                <ImportEntityForm defaultKind="LOCATION" />
              </div>
            </>
          )}
          {view === "borders" && <BorderForm realms={options.realms} licenses={options.licenses} />}

          {facts && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
                <nav aria-label="Status" className="flex flex-wrap gap-2">
                  {(Object.keys(STATUS) as FactFilter[]).map((s) => (
                    <Link
                      key={s}
                      href={
                        `/admin/timelines?view=${view}&status=${s}${q ? `&q=${encodeURIComponent(q)}` : ""}` as Route
                      }
                      aria-current={s === status ? "page" : undefined}
                      className={pill(s === status)}
                    >
                      {STATUS[s]} ({facts.counts[s]})
                    </Link>
                  ))}
                </nav>
                <form role="search" aria-label="Search facts" className="flex items-end gap-2">
                  <input type="hidden" name="view" value={view} />
                  <input type="hidden" name="status" value={status} />
                  <div className="space-y-1.5">
                    <label htmlFor="facts-q" className="text-sm font-medium">
                      Search
                    </label>
                    <Input id="facts-q" name="q" type="search" defaultValue={q} />
                  </div>
                  <Button type="submit" variant="outline">
                    Search
                  </Button>
                </form>
              </div>
              <ul className="divide-y" aria-label={`${VIEWS[view].title}: ${STATUS[status]}`}>
                {facts.rows.map((f) => (
                  <Fact key={f.claimId} fact={f} canVerify={canVerify} />
                ))}
                {facts.rows.length === 0 && (
                  <li className="py-4 text-sm text-muted-foreground">Nothing here.</li>
                )}
              </ul>
              {facts.more && (
                <p className="text-sm text-muted-foreground">
                  Only the first 100 are listed. Search to narrow them down.
                </p>
              )}
              {!canVerify && <p className="text-sm text-muted-foreground">Editors verify facts.</p>}
            </>
          )}

          {view === "borders" && (
            <ul className="divide-y" aria-label="Border files">
              {borders.map((b) => (
                <li key={b.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
                  <div className="text-sm">
                    <p className="font-semibold">
                      {b.entity.name}: {b.label}{" "}
                      <span className="font-mono text-xs font-normal text-muted-foreground">
                        {b.status.toLowerCase()}
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      {b.when} · {b.approximate ? "approximate" : "surveyed or treaty border"} ·{" "}
                      {b.sourceUrl ? (
                        <a
                          href={b.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline underline-offset-4"
                        >
                          {b.sourceName} (new tab)
                        </a>
                      ) : (
                        b.sourceName
                      )}{" "}
                      · {b.license} · {b.attribution}
                    </p>
                  </div>
                  {canVerify && (
                    <BorderDecision
                      id={b.id}
                      label={`${b.entity.name}, ${b.label}`}
                      status={b.status}
                    />
                  )}
                </li>
              ))}
              {borders.length === 0 && (
                <li className="py-4 text-sm text-muted-foreground">
                  No borders yet. The map shows positions only until a sourced outline is added.
                </li>
              )}
            </ul>
          )}
        </TimelineNotices>
      </section>

      {view === "reigns" && (
        <section
          aria-labelledby="offices-title"
          className="space-y-3 rounded-3xl border bg-card p-6"
        >
          <h2 id="offices-title" className="text-2xl font-bold">
            Offices
          </h2>
          <ul className="divide-y">
            {offices.map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <span>
                  <strong>{o.name}</strong>{" "}
                  <span className="text-muted-foreground">
                    · {o.holders} {o.holders === 1 ? "holder" : "holders"}
                    {o.realm ? ` · ${o.realm.name}` : " · not assigned to a state"}
                  </span>
                </span>
                {canVerify && (
                  <OfficeForm
                    key={`${o.id}-${o.realm?.id}-${o.type}`}
                    office={o}
                    realms={options.realms}
                    types={OFFICE_TYPES}
                  />
                )}
              </li>
            ))}
            {offices.length === 0 && (
              <li className="py-3 text-muted-foreground">
                No offices yet. They arrive with imported people.
              </li>
            )}
          </ul>
        </section>
      )}
    </div>
  );
}

function Fact({ fact, canVerify }: { fact: FactRow; canVerify: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-4">
      <div className="min-w-0 flex-1 basis-80 text-sm">
        <p className="font-semibold">{fact.statement}</p>
        <p className="mt-0.5 text-muted-foreground">
          {fact.when && <>{fact.when} · </>}
          {fact.certainty.toLowerCase()} · {fact.origin.toLowerCase()}
          {fact.disputed && " · conflicts with another claim"}
          {fact.entity && (
            <>
              {" · "}
              <Link
                href={`/admin/entities/${fact.entity.id}` as Route}
                className="text-primary underline underline-offset-4"
              >
                {fact.entity.name}
              </Link>
            </>
          )}
          {fact.article && (
            <>
              {" · article "}
              <Link
                href={`/admin/articles/${fact.article.id}` as Route}
                className="text-primary underline underline-offset-4"
              >
                {fact.article.title}
              </Link>
            </>
          )}
        </p>
        <ul className="mt-1 text-xs">
          {fact.sources.map((s, i) => (
            <li key={i}>
              Source:{" "}
              {s.url ? (
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline underline-offset-4"
                >
                  {s.title} (new tab)
                </a>
              ) : (
                s.title
              )}
              {s.locator && `, ${s.locator}`}
            </li>
          ))}
          {fact.sources.length === 0 && (
            <li className="text-destructive">No source: it cannot be verified.</li>
          )}
        </ul>
      </div>
      {canVerify && (
        <FactDecision
          claimId={fact.claimId}
          statement={fact.statement}
          verification={fact.verification}
          certainty={fact.certainty}
          certainties={CERTAINTIES}
        />
      )}
    </li>
  );
}
