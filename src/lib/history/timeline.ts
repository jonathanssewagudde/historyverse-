import { formatHistoricalDate, fromAstronomicalYear } from "./dates";

/** Geometry of the visual timeline. Years here are astronomical (see dates.ts). Pure functions. */

export interface Span {
  id: string;
  from: number;
  to: number;
}

/** Pixels from the left edge for a year. */
export const xOf = (year: number, start: number, pxPerYear: number) => (year - start) * pxPerYear;

/**
 * Put each item in the first lane where neither its bar nor its label overlaps an earlier one.
 * Items must be sorted by `from`.
 */
export function packLanes(items: Span[], pxPerYear: number, labelPx: number): Map<string, number> {
  const ends: number[] = [];
  const lanes = new Map<string, number>();
  for (const item of items) {
    const left = item.from * pxPerYear;
    // The label follows its bar.
    const right = Math.max((item.to + 1) * pxPerYear, left + 10) + labelPx;
    let lane = ends.findIndex((end) => end <= left);
    if (lane === -1) lane = ends.push(0) - 1;
    ends[lane] = right + 8;
    lanes.set(item.id, lane);
  }
  return lanes;
}

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000, 50_000];

/** Round years to label, at least `minPx` apart: ..., 200 BCE, 100 BCE, 1 CE, 100, 200, ... */
export function ticks(from: number, to: number, pxPerYear: number, minPx = 80) {
  const step = STEPS.find((s) => s * pxPerYear >= minPx) ?? STEPS.at(-1)!;
  const years: number[] = [];
  // Historical numbering has no year 0, so round BCE years are one off in astronomical terms.
  for (let k = Math.floor(from / step) - 1; k * step <= to + step; k++) {
    const historical = k * step;
    const astro = historical > 0 ? historical : historical === 0 ? 1 : historical + 1;
    if (astro >= from && astro <= to && years.at(-1) !== astro) years.push(astro);
  }
  return years.map((year) => ({
    year,
    label: formatHistoricalDate({ year: fromAstronomicalYear(year), precision: "year" }),
  }));
}
