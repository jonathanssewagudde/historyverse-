import { describe, expect, it } from "vitest";

import { packLanes, ticks } from "./timeline";

describe("timeline geometry", () => {
  it("shares a lane only when neither bars nor labels overlap", () => {
    const lanes = packLanes(
      [
        { id: "a", from: 1800, to: 1810 },
        { id: "b", from: 1805, to: 1806 },
        { id: "c", from: 1811, to: 1811 },
        { id: "d", from: 1870, to: 1950 },
      ],
      2,
      100,
    );
    expect(Object.fromEntries(lanes)).toEqual({ a: 0, b: 1, c: 2, d: 0 });
  });

  it("labels round years across the BCE/CE boundary, with no year zero", () => {
    expect(ticks(-199, 250, 1).map((t) => t.label)).toEqual([
      "200 BCE",
      "100 BCE",
      "1 CE",
      "100 CE",
      "200 CE",
    ]);
    expect(ticks(1880, 1905, 20).map((t) => t.label)).toEqual([
      "1880",
      "1885",
      "1890",
      "1895",
      "1900",
      "1905",
    ]);
  });
});
