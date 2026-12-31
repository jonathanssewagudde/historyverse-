"use client";

import { CalendarDays } from "lucide-react";
import { useSyncExternalStore } from "react";

import { LocalToday, localToday } from "@/components/history/local-today";
import { formatMonthDay } from "@/lib/history/month-day";

const noop = () => () => {};

/** Today's date comes from the visitor's browser; events come from verified, sourced dates. */
export function TodayInHistory() {
  const today = useSyncExternalStore(
    noop,
    () => formatMonthDay(localToday()),
    () => null,
  );

  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,20rem)_1fr]">
      <div className="flex rotate-[-1.5deg] flex-col justify-between gap-8 self-start rounded-3xl bg-gradient-to-br from-primary to-pink p-6 text-[oklch(0.99_0_0)] shadow-[0_25px_60px_-25px_var(--glow)] sm:p-8">
        <CalendarDays className="size-7" aria-hidden />
        <div>
          <p className="font-mono text-xs">on this day</p>
          <p
            className="mt-1 font-display text-5xl leading-none font-extrabold tracking-tight"
            data-testid="today-date"
          >
            {today ?? "Today"}
          </p>
        </div>
      </div>
      <LocalToday limit={3} />
    </div>
  );
}
