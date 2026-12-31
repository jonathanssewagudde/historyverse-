"use client";

import { useEffect, useState } from "react";

import { DayList } from "@/components/history/day-list";
import { formatMonthDay, monthDayParam, type MonthDay } from "@/lib/history/month-day";
import type { DayEntry } from "@/server/history/evidence";

/** The visitor's own date. The page shell is prerendered, so the server cannot know it. */
export function localToday(): MonthDay {
  const now = new Date();
  return { month: now.getMonth() + 1, day: now.getDate() };
}

export function LocalToday({ limit }: { limit?: number }) {
  const [state, setState] = useState<{ day: string; entries: DayEntry[] | "failed" } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const today = localToday();
    const day = formatMonthDay(today);
    fetch(`/api/on-this-day?date=${monthDayParam(today)}`, { signal: abort.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("unavailable"))))
      .then((body: { entries: DayEntry[] }) => setState({ day, entries: body.entries }))
      .catch(() => {
        if (!abort.signal.aborted) setState({ day, entries: "failed" });
      });
    return () => abort.abort();
  }, []);

  if (!state) return <div className="h-40 animate-pulse rounded-3xl bg-muted" aria-busy="true" />;
  if (state.entries === "failed")
    return (
      <p role="status" className="rounded-3xl border border-dashed p-6 text-sm">
        Today&apos;s events could not be loaded. Please try again later.
      </p>
    );
  return <DayList entries={state.entries.slice(0, limit)} day={state.day} />;
}
