import { expect, it } from "vitest";

import { splitPassages } from "./passages";

const source = (marker: number) => ({ marker, title: `S${marker}`, url: null, locator: null });
const long = "word ".repeat(60).trim();

it("splits at paragraphs, joins short ones, and gives each only the sources it cites", () => {
  const out = splitPassages([
    {
      id: "a",
      heading: "One",
      body: `Short.[^1]\n\n${long}[^2]\n\n${long}[^3][^3]`,
      sources: [source(1), source(2), source(3), source(4)],
    },
    { id: null, heading: null, body: "Tail.", sources: [source(1)] },
  ]);
  expect(out.map((p) => p.sources.map((s) => s.title))).toEqual([["S1", "S2"], ["S3"], []]);
  expect(out.map((p) => p.sectionId)).toEqual(["a", "a", null]);
  expect(out[0]!.body).toContain("Short.");
  expect(out.every((p) => !p.body.includes("[^"))).toBe(true);
});
