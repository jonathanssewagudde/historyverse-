import { Suspense } from "react";

import { DayList } from "@/components/history/day-list";
import { LocalToday } from "@/components/history/local-today";
import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import {
  formatMonthDay,
  MONTH_NAMES,
  parseMonthDay,
  toMonthDay,
  type MonthDay,
} from "@/lib/history/month-day";
import { getDb } from "@/server/db/client";
import { getOnThisDay } from "@/server/history/evidence";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Today in History",
  description: "Events on this day of the year, each checked against a cited source.",
  path: "/today-in-history",
});

const select =
  "h-11 rounded-full border border-input bg-background px-4 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

type Params = Promise<Record<string, string | string[] | undefined>>;

export default function TodayPage({ searchParams }: PageProps<"/today-in-history">) {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>📅</span> on this day
      </p>
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Day searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** ?date=10-09 (links) or ?month=10&day=9 (the form). */
function chosenDay(params: Awaited<Params>): { day: MonthDay | null; asked: boolean } {
  if (typeof params.date === "string") return { day: parseMonthDay(params.date), asked: true };
  if (typeof params.month === "string" || typeof params.day === "string")
    return { day: toMonthDay(Number(params.month), Number(params.day)), asked: true };
  return { day: null, asked: false };
}

async function Day({ searchParams }: { searchParams: Params }) {
  const { day, asked } = chosenDay(await searchParams);
  return (
    <>
      <h1 className="text-4xl font-extrabold sm:text-5xl">
        {day ? formatMonthDay(day) : "Today in History"}
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Dates are shown in the calendar their source uses. A date marked “Julian” falls some days
        later in today&apos;s calendar.
      </p>
      <form className="mt-6 flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm font-semibold">
          <span className="block">
            <T>Day</T>
          </span>
          <select name="day" defaultValue={day?.day ?? 1} key={day?.day} className={select}>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-semibold">
          <span className="block">
            <T>Month</T>
          </span>
          <select name="month" defaultValue={day?.month ?? 1} key={day?.month} className={select}>
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" className="h-11">
          <T>Show</T>
        </Button>
      </form>
      <div className="mt-8">
        <h2 className="sr-only">Events</h2>
        {day ? (
          <DayList
            entries={await getOnThisDay(getDb(), day.month, day.day)}
            day={formatMonthDay(day)}
          />
        ) : asked ? (
          <p role="status" className="rounded-3xl border border-dashed p-6 text-sm">
            That day does not exist. Please choose another.
          </p>
        ) : (
          <LocalToday />
        )}
      </div>
    </>
  );
}
