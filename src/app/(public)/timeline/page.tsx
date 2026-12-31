import { CalendarRange } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { CertaintyNote, EvidenceList } from "@/components/history/evidence-list";
import { TimelineChart } from "@/components/history/timeline-chart";
import { EmptyState } from "@/components/home/empty-state";
import { centuryOf, fromAstronomicalYear, ordinal, yearSpan } from "@/lib/history/dates";
import { formatEraRange, worldEras } from "@/lib/history/eras";
import { cn } from "@/lib/utils";
import { getDb } from "@/server/db/client";
import {
  getTimeline,
  TIMELINE_KINDS,
  type TimelineItem,
  type TimelineKind,
} from "@/server/history/evidence";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Timeline",
  description: "Events, reigns, states and lives, each checked against a cited source.",
  path: "/timeline",
});

const KIND_LABEL: Record<TimelineKind, string> = {
  event: "Events",
  reign: "Reigns",
  state: "States",
  life: "Lives",
};

export default function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>⏳</span>
        zoom through time
      </p>
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Timeline searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const pill = (active: boolean) =>
  cn(
    "rounded-full border px-4 py-2 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active ? "border-lime bg-lime text-lime-foreground" : "bg-card hover:border-primary",
  );

const centuryLabel = (item: TimelineItem) => {
  const c = centuryOf(fromAstronomicalYear(item.from));
  return `${ordinal(Math.abs(c))} century${c < 0 ? " BCE" : c <= 10 ? " CE" : ""}`;
};

async function Timeline({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const aboutSlug = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(one("about")) ? one("about") : "";
  const era = worldEras.find((e) => e.id === one("era"));
  const kind = TIMELINE_KINDS.find((k) => k === one("kind"));
  const { about, items: all } = await getTimeline(getDb(), {
    about: aboutSlug || undefined,
    kinds: kind ? [kind] : undefined,
  });
  const from = era?.start ? yearSpan(era.start).from : -Infinity;
  const to = era?.end ? yearSpan(era.end).to : Infinity;
  const items = all.filter((i) => i.to >= from && i.from <= to);
  const href = (change: Record<string, string>) => {
    const next = { about: aboutSlug, era: era?.id ?? "", kind: kind ?? "", ...change };
    const query = new URLSearchParams(Object.entries(next).filter(([, v]) => v));
    return `/timeline${query.size > 0 ? `?${query}` : ""}` as Route;
  };
  const centuries = new Map<string, TimelineItem[]>();
  for (const i of items) {
    const label = centuryLabel(i);
    centuries.set(label, [...(centuries.get(label) ?? []), i]);
  }

  return (
    <>
      <h1 className="text-4xl font-extrabold sm:text-6xl">
        {about ? `Timeline of ${about}` : "Timeline"}
      </h1>
      <p className="mt-3 max-w-2xl text-lg text-muted-foreground">
        Every date here was checked by an editor against the source shown with it. Dates keep the
        precision of their source: a year is never turned into a day.
      </p>
      {aboutSlug && (
        <p className="mt-3">
          <Link href={href({ about: "" })} className="text-primary underline underline-offset-4">
            Show the whole timeline
          </Link>
        </p>
      )}

      <nav aria-label="Eras" className="mt-8 flex flex-wrap gap-2">
        <Link
          href={href({ era: "" })}
          aria-current={!era ? "true" : undefined}
          className={pill(!era)}
        >
          All eras
        </Link>
        {worldEras.map((e) => (
          <Link
            key={e.id}
            href={href({ era: e.id })}
            aria-current={era?.id === e.id ? "true" : undefined}
            className={pill(era?.id === e.id)}
            title={formatEraRange(e)}
          >
            {e.name}
          </Link>
        ))}
      </nav>
      <nav aria-label="Kinds of dates" className="mt-2 flex flex-wrap gap-2">
        <Link
          href={href({ kind: "" })}
          aria-current={!kind ? "true" : undefined}
          className={pill(!kind)}
        >
          Everything
        </Link>
        {TIMELINE_KINDS.map((k) => (
          <Link
            key={k}
            href={href({ kind: k })}
            aria-current={kind === k ? "true" : undefined}
            className={pill(kind === k)}
          >
            {KIND_LABEL[k]}
          </Link>
        ))}
      </nav>
      {era && (
        <p className="mt-3 text-sm text-muted-foreground">
          {era.name}: {formatEraRange(era)}. Era boundaries are teaching conventions, largely from
          European historiography, and vary by region.
        </p>
      )}

      <div className="mt-6">
        {items.length === 0 ? (
          <EmptyState icon={CalendarRange} title="No verified dates here yet">
            Dates appear once an editor has checked them against their source.
            {(era || kind || aboutSlug) && " Try another era or show everything."}
          </EmptyState>
        ) : (
          <>
            <TimelineChart
              key={`${aboutSlug}-${era?.id}-${kind}`}
              items={items.map(
                ({ id, kind: k, title, when, from: f, to: t, openEnd, certainty }) => ({
                  id,
                  kind: k,
                  title,
                  when,
                  from: f,
                  to: t,
                  openEnd,
                  certainty,
                }),
              )}
            />
            {[...centuries].map(([label, list]) => (
              <section
                key={label}
                aria-labelledby={`c-${label.replace(/\W+/g, "-")}`}
                className="mt-10"
              >
                <h2 id={`c-${label.replace(/\W+/g, "-")}`} className="text-2xl font-extrabold">
                  {label}
                </h2>
                <ol className="mt-4 space-y-3 border-l-2 pl-5">
                  {list.map((i) => (
                    <li
                      key={i.id}
                      id={`item-${i.id}`}
                      className="scroll-mt-28 rounded-2xl target:bg-muted target:p-3"
                    >
                      <p className="flex flex-wrap items-center gap-2 font-mono text-sm text-primary">
                        {i.when}
                        <CertaintyNote certainty={i.certainty} />
                      </p>
                      <p className="font-semibold">
                        {i.href ? (
                          <Link
                            href={i.href as Route}
                            className="underline-offset-4 hover:underline"
                          >
                            {i.title}
                          </Link>
                        ) : (
                          i.title
                        )}
                      </p>
                      <EvidenceList sources={i.sources} />
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </>
        )}
      </div>
    </>
  );
}
