"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { packLanes, ticks, xOf } from "@/lib/history/timeline";
import { cn } from "@/lib/utils";

export interface ChartItem {
  id: string;
  kind: "event" | "reign" | "state" | "life";
  title: string;
  when: string;
  from: number;
  to: number;
  openEnd: boolean;
  certainty: string | null;
}

const LANE = 34;
const LABEL = 190;
const colors: Record<ChartItem["kind"], string> = {
  event: "bg-pink",
  reign: "bg-lime",
  state: "bg-primary",
  life: "bg-cyan",
};

/**
 * The drawn timeline. It repeats what the list below it says, so it is hidden from screen readers
 * except for its summary; the scroll area itself can be reached and scrolled with the keyboard.
 */
export function TimelineChart({ items }: { items: ChartItem[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { start, end } = useMemo(() => {
    const first = Math.min(...items.map((i) => i.from));
    const last = Math.max(...items.map((i) => i.to));
    const margin = Math.max(2, Math.round((last - first) * 0.03));
    return { start: first - margin, end: last + margin };
  }, [items]);
  const fit = Math.max(280, width - LABEL) / (end - start + 1);
  const pxPerYear = fit * zoom;
  const lanes = useMemo(() => packLanes(items, pxPerYear, LABEL), [items, pxPerYear]);
  const laneCount = Math.max(0, ...lanes.values()) + 1;
  const total = xOf(end, start, pxPerYear) + LABEL;

  const zoomTo = (next: number) => {
    const el = box.current;
    const centre = el ? (el.scrollLeft + el.clientWidth / 2) / total : 0.5;
    setZoom(next);
    requestAnimationFrame(() => {
      if (el) el.scrollLeft = centre * el.scrollWidth - el.clientWidth / 2;
    });
  };

  return (
    <div className="rounded-3xl border bg-card p-3 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-3 text-xs" aria-label="Colours">
          {(
            [
              ["state", "States"],
              ["reign", "Reigns"],
              ["life", "Lives"],
              ["event", "Events"],
            ] as const
          ).map(([kind, text]) => (
            <li key={kind} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-3 rounded-full", colors[kind])} />
              {text}
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => zoomTo(Math.max(1, zoom / 2))}
            disabled={zoom <= 1}
            aria-label="Zoom out"
          >
            <Minus aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => zoomTo(Math.min(64, zoom * 2))}
            disabled={zoom >= 64}
            aria-label="Zoom in"
          >
            <Plus aria-hidden />
          </Button>
        </div>
      </div>
      <div
        ref={box}
        role="region"
        aria-label={`Drawn timeline of ${items.length} dates. The same dates are listed below.`}
        tabIndex={0}
        className="overflow-x-auto rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div
          aria-hidden
          className="relative"
          style={{ width: total, height: laneCount * LANE + 36 }}
        >
          {ticks(start, end, pxPerYear).map((t) => (
            <div
              key={t.year}
              className="absolute inset-y-0 border-l border-dashed"
              style={{ left: xOf(t.year, start, pxPerYear) }}
            >
              <span className="ml-1 font-mono text-xs whitespace-nowrap text-muted-foreground">
                {t.label}
              </span>
            </div>
          ))}
          {items.map((i) => {
            const left = xOf(i.from, start, pxPerYear);
            const bar = Math.max(10, (i.to - i.from + 1) * pxPerYear);
            return (
              <a
                key={i.id}
                href={`#item-${i.id}`}
                tabIndex={-1}
                title={`${i.title}, ${i.when}${i.certainty ? ` (${i.certainty})` : ""}`}
                className="absolute flex h-7 items-center hover:z-10"
                style={{ left, top: lanes.get(i.id)! * LANE + 28 }}
              >
                <span
                  className={cn(
                    "h-2.5 shrink-0 rounded-full",
                    colors[i.kind],
                    i.certainty && "opacity-60",
                    i.openEnd && "rounded-r-none",
                  )}
                  style={{ width: bar }}
                />
                <span
                  className="ml-1.5 truncate rounded bg-card/90 px-1 text-xs font-medium"
                  style={{ maxWidth: LABEL - 20 }}
                >
                  {i.title}
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </div>
  );
}
