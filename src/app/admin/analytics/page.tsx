import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AccessDenied } from "@/components/admin/access-denied";
import { DayChart } from "@/components/admin/day-chart";
import { cn } from "@/lib/utils";
import {
  analyticsEnabled,
  previousViews,
  topKeys,
  viewsPerDay,
  type CountRow,
} from "@/server/analytics/counts";
import { authorize } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { monthlyCommittedUsd } from "@/server/jobs/service";

export const metadata: Metadata = { title: "Analytics" };

const RANGES = [7, 30, 90] as const;
const number = (n: number) => n.toLocaleString("en-GB");
const sum = (rows: CountRow[]) => rows.reduce((n, r) => n + r.count, 0);

const ASK_LABEL: Record<string, string> = {
  answer: "Written answer, checked",
  passages: "Quoted passages",
  none: "Nothing found",
};

export default function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  return (
    <Suspense
      fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
    >
      <Analytics searchParams={searchParams} />
    </Suspense>
  );
}

async function Analytics({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await authorize("analytics:view", "/admin/analytics");
  if (!auth.allowed) return <AccessDenied role={auth.user.role} />;
  const wanted = Number((await searchParams).days);
  const days = RANGES.find((r) => r === wanted) ?? 30;
  const db = getDb();
  const [perDay, before, pages, referrers, searches, empty, asked, errors, spent] =
    await Promise.all([
      viewsPerDay(db, days),
      previousViews(db, days),
      topKeys(db, "VIEW", days, 10),
      topKeys(db, "REFERRER", days, 10),
      topKeys(db, "SEARCH", days, 10),
      topKeys(db, "SEARCH_EMPTY", days, 10),
      topKeys(db, "ASK", days, 10),
      topKeys(db, "ERROR", days, 10),
      monthlyCommittedUsd(db),
    ]);
  const views = perDay.reduce((n, d) => n + d.count, 0);
  const questions = sum(asked);
  const failures = sum(errors);
  const enabled = analyticsEnabled();

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <section className="rounded-3xl border bg-card p-6 sm:p-8">
        <p className="font-mono text-xs text-muted-foreground">ai studio · analytics</p>
        <h1 className="mt-2 text-4xl font-extrabold">Analytics</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Totals per day, counted by this site itself: no cookies and nothing about who visited, so
          these are page views, not people. Your team&apos;s own visits to the public site are
          included. Readers who ask not to be tracked, and most bots, are not.
        </p>
        {!enabled && (
          <p role="status" className="mt-4 rounded-2xl bg-muted p-4 text-sm font-medium">
            Counting is switched off (ANALYTICS_PROVIDER or INTEGRATIONS_DISABLED). Only older
            totals and server errors are shown.
          </p>
        )}
      </section>

      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {RANGES.map((r) => (
          <Link
            key={r}
            href={`/admin/analytics?days=${r}`}
            aria-current={r === days ? "page" : undefined}
            className={cn(
              "rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
              r === days
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:border-primary",
            )}
          >
            Last {r} days
          </Link>
        ))}
      </nav>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Page views"
          value={number(views)}
          note={
            before === null
              ? "No earlier period to compare with yet"
              : `${number(before)} in the ${days} days before`
          }
        />
        <Tile label="Questions to Ask History" value={number(questions)} />
        <Tile
          label="Server errors"
          value={number(failures)}
          note={failures ? "Details are in the server log" : undefined}
        />
        <Tile
          label="AI spending this month"
          value={`$${spent.toFixed(2)}`}
          note={`Spent and approved; limit $${getServerEnv().env.AI_MONTHLY_BUDGET_USD.toFixed(2)}`}
        />
      </dl>

      <section aria-labelledby="views-title" className="rounded-3xl border bg-card p-6">
        <h2 id="views-title" className="mb-8 text-2xl font-bold">
          Page views per day
        </h2>
        {views === 0 ? (
          <p className="text-sm text-muted-foreground">
            No page views in this period{enabled ? " yet" : ""}.
          </p>
        ) : (
          <DayChart days={perDay} unit="views" />
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Ranking title="Most opened pages" rows={pages} head="page" empty="No pages opened yet." />
        <Ranking
          title="Where visits came from"
          note="Sites that linked here, first page of a visit only."
          rows={referrers}
          head="site"
          empty="No visits from other sites yet."
        />
        <Ranking
          title="Searches"
          note="Words that look like personal details are never kept, and rare searches are deleted after 30 days."
          rows={searches}
          head="search"
          empty="No searches yet."
        />
        <Ranking
          title="Searches that found nothing"
          note="Subjects readers wanted and the site does not cover yet."
          rows={empty}
          head="search"
          empty="None yet."
        />
        <Ranking
          title="How Ask History answered"
          note="Questions themselves are never stored."
          rows={asked.map((r) => ({ ...r, key: ASK_LABEL[r.key] ?? r.key }))}
          head="answer"
          empty="No questions yet."
        />
        <Ranking
          title="Server errors by page"
          rows={errors}
          head="route"
          empty="None recorded in this period."
        />
      </div>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-3xl border bg-card p-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold">{value}</dd>
      {note && <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Ranking({
  title,
  note,
  rows,
  head,
  empty,
}: {
  title: string;
  note?: string;
  rows: CountRow[];
  head: string;
  empty: string;
}) {
  return (
    <section aria-label={title} className="rounded-3xl border bg-card p-6">
      <h2 className="text-xl font-bold">{title}</h2>
      {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="font-mono text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-1.5 font-normal">
                {head}
              </th>
              <th scope="col" className="py-1.5 text-right font-normal">
                times
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="py-2 pr-4 font-medium break-all">
                  {r.key}
                </th>
                <td className="py-2 text-right tabular-nums">{number(r.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
