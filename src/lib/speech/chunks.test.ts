import { expect, it } from "vitest";

import { speechChunks } from "./chunks";

it("keeps every word, in order, in pieces a speech engine can finish", () => {
  const text = `${"A sentence of some length here. ".repeat(20)}${"word ".repeat(100)}`;
  const chunks = speechChunks(["Title.", text, "  "]);
  expect(chunks.every((c) => c.length <= 220 && c.trim() === c && c)).toBe(true);
  expect(chunks.join(" ")).toBe(`Title. ${text.trim()}`);
});

it("does not stop after an abbreviation of one letter", () => {
  expect(speechChunks(["Founded c. 1500 by J. Speke. Then more."], 30)).toEqual([
    "Founded c. 1500 by J. Speke.",
    "Then more.",
  ]);
});
