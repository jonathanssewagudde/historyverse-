import type { Route } from "next";
import Link from "next/link";

import { CertaintyNote, EvidenceList } from "@/components/history/evidence-list";
import type { DayEntry } from "@/server/history/evidence";

/** Events on one day of the year, each with its date, certainty and source. */
export function DayList({ entries, day }: { entries: DayEntry[]; day: string }) {
  if (entries.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed bg-card/60 p-6 sm:p-8">
        <h3 className="text-xl font-bold">Nothing verified for {day} yet</h3>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Only events an editor has checked against a source, and whose exact day is known, appear
          here. An event known only to its month or year is never put on a day.
        </p>
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {entries.map((e) => (
        <li key={e.id} className="rounded-3xl border bg-card p-5">
          <p className="flex flex-wrap items-center gap-2 font-mono text-xs font-medium text-primary">
            {e.when} <CertaintyNote certainty={e.certainty} />
          </p>
          <p className="mt-1 text-lg font-bold">
            {e.href ? (
              <Link href={e.href as Route} className="underline-offset-4 hover:underline">
                {e.title}
              </Link>
            ) : (
              e.title
            )}
          </p>
          <EvidenceList sources={e.sources} />
        </li>
      ))}
    </ul>
  );
}
