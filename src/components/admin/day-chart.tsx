"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

const label = (day: string, style: "short" | "long") =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: style === "short" ? "short" : "long",
    ...(style === "long" ? { weekday: "long" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

/** A clean axis top: 1, 2 or 5 times a power of ten, at least 4 so ticks are whole numbers. */
export function axisTop(max: number): number {
  if (max <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 4, 5, 10].find((s) => s * power >= max)!;
  const top = step * power;
  return top % 4 === 0 || top % 2 === 0 ? top : top * 2;
}

/** One column per day. Every value is also in the table below the chart. */
export function DayChart({
  days,
  unit,
}: {
  days: { day: string; count: number }[];
  /** Word after a number, e.g. "views". */
  unit: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const top = axisTop(Math.max(...days.map((d) => d.count)));
  const ticks = [top, top / 2, 0];
  const shown = active === null ? null : days[active]!;
  const every = Math.ceil(days.length / 6);

  return (
    <div>
      <div className="flex gap-3">
        <div
          aria-hidden
          className="flex h-52 flex-col justify-between text-right font-mono text-xs text-muted-foreground"
        >
          {ticks.map((t) => (
            <span key={t} className="-my-2">
              {t.toLocaleString("en-GB")}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden className="absolute inset-x-0 top-0 h-52">
            {ticks.map((t) => (
              <div
                key={t}
                className="absolute inset-x-0 h-px bg-border"
                style={{ top: `${100 - (t / top) * 100}%` }}
              />
            ))}
          </div>
          <div
            role="group"
            aria-label={`${unit} per day; use the left and right arrow keys to read each day`}
            tabIndex={0}
            className="relative flex h-52 items-stretch rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onFocus={() => setActive((a) => a ?? days.length - 1)}
            onKeyDown={(e) => {
              const move = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
              if (!move) return;
              e.preventDefault();
              setActive((a) =>
                Math.max(0, Math.min(days.length - 1, (a ?? days.length - 1) + move)),
              );
            }}
          >
            {days.map((d, i) => (
              <div
                key={d.day}
                className="flex min-w-0 flex-1 items-end justify-center px-px"
                onPointerMove={() => setActive(i)}
              >
                <div
                  data-testid="day-bar"
                  className={cn(
                    "w-full max-w-6 rounded-t-[4px] bg-[#7126e0] dark:bg-[#925ffa]",
                    active !== null && active !== i && "opacity-45",
                  )}
                  style={{ height: `${(d.count / top) * 100}%` }}
                />
              </div>
            ))}
          </div>
          {shown && (
            <div
              className="pointer-events-none absolute -top-3 z-10 -translate-x-1/2 -translate-y-full rounded-xl border bg-popover px-3 py-2 text-center text-xs whitespace-nowrap shadow-lg"
              style={{
                left: `clamp(4.5rem, ${((active! + 0.5) / days.length) * 100}%, calc(100% - 4.5rem))`,
              }}
            >
              <strong className="block text-base tabular-nums">
                {shown.count.toLocaleString("en-GB")} {unit}
              </strong>
              <span className="text-muted-foreground">{label(shown.day, "long")}</span>
            </div>
          )}
          <p className="sr-only" role="status">
            {shown && `${label(shown.day, "long")}: ${shown.count} ${unit}`}
          </p>
          <div aria-hidden className="mt-2 flex font-mono text-xs text-muted-foreground">
            {days.map((d, i) => (
              <span key={d.day} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
                {i % every === 0 && i <= days.length - every / 2 && (
                  // Phones have room for every second label.
                  <span className={(i / every) % 2 === 1 ? "hidden sm:inline" : undefined}>
                    {label(d.day, "short")}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">Show as a table</summary>
        <div
          role="region"
          aria-label={`${unit} per day, table`}
          tabIndex={0}
          className="mt-3 max-h-72 overflow-y-auto rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <table className="w-full max-w-sm text-left tabular-nums">
            <thead className="font-mono text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-1.5 font-normal">
                  day (UTC)
                </th>
                <th scope="col" className="py-1.5 text-right font-normal">
                  {unit}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <th scope="row" className="py-1.5 font-normal">
                    {label(d.day, "long")}
                  </th>
                  <td className="py-1.5 text-right">{d.count.toLocaleString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
