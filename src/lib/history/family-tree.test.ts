import { describe, expect, it } from "vitest";

import { layoutFamilyTree, NODE, type TreeLink } from "./family-tree";

const people = (...ids: string[]) => ids.map((id, i) => ({ id, order: i }));
const parent = (from: string, to: string, tentative = false): TreeLink => ({
  from,
  to,
  type: "PARENT_OF",
  tentative,
});
const spouse = (from: string, to: string): TreeLink => ({
  from,
  to,
  type: "SPOUSE_OF",
  tentative: false,
});

describe("layoutFamilyTree", () => {
  it("puts children below parents and partners side by side", () => {
    const { groups } = layoutFamilyTree(people("king", "queen", "heir", "sister"), [
      spouse("king", "queen"),
      parent("king", "heir"),
      parent("queen", "heir"),
      parent("king", "sister"),
    ]);
    expect(groups).toHaveLength(1);
    const at = Object.fromEntries(groups[0]!.people.map((p) => [p.id, p]));
    expect(at.king!.y).toBe(at.queen!.y);
    expect(Math.abs(at.king!.x - at.queen!.x)).toBe(NODE.width + NODE.gapX);
    expect(at.heir!.y).toBeGreaterThan(at.king!.y);
    expect(at.sister!.y).toBe(at.heir!.y);
  });

  it("never overlaps two people, even in a wide family", () => {
    const kids = Array.from({ length: 9 }, (_, i) => `child${i}`);
    const grandkids = Array.from({ length: 6 }, (_, i) => `grandchild${i}`);
    const { groups } = layoutFamilyTree(people("root", ...kids, ...grandkids), [
      ...kids.map((k) => parent("root", k)),
      ...grandkids.map((g, i) => parent(`child${i % 2 === 0 ? 0 : 8}`, g)),
    ]);
    const placed = groups[0]!.people;
    for (const a of placed)
      for (const b of placed)
        if (a.id < b.id && a.y === b.y)
          expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(NODE.width + NODE.gapX - 1);
    expect(Math.min(...placed.map((p) => p.x))).toBe(0);
  });

  it("keeps unconnected people apart instead of implying a link", () => {
    const { groups } = layoutFamilyTree(people("early", "earlyson", "late"), [
      parent("early", "earlyson"),
    ]);
    expect(groups.map((g) => g.people.map((p) => p.id))).toEqual([["early", "earlyson"], ["late"]]);
    expect(groups[1]!.lines).toEqual([]);
  });

  it("puts a parent with an otherwise unknown origin just above the child", () => {
    const { groups } = layoutFamilyTree(people("a", "b", "c", "mother"), [
      parent("a", "b"),
      parent("b", "c"),
      parent("mother", "c"),
    ]);
    const gen = Object.fromEntries(groups[0]!.people.map((p) => [p.id, p.generation]));
    expect(gen).toEqual({ a: 0, b: 1, mother: 1, c: 2 });
  });

  it("reports contradictory parentage instead of drawing or hanging", () => {
    const { groups, contradictions } = layoutFamilyTree(people("a", "b"), [
      parent("a", "b"),
      parent("b", "a"),
      parent("a", "a"),
    ]);
    expect(contradictions).toHaveLength(2);
    expect(groups[0]!.lines).toHaveLength(1);
  });

  it("settles even when partners are also ancestor and descendant", () => {
    const { groups } = layoutFamilyTree(people("a", "b"), [parent("a", "b"), spouse("a", "b")]);
    expect(groups[0]!.people).toHaveLength(2);
  });

  it("marks tentative links and ignores links to people who are not shown", () => {
    const { groups } = layoutFamilyTree(people("a", "b"), [
      parent("a", "b", true),
      parent("hidden", "b"),
    ]);
    expect(groups[0]!.lines).toEqual([expect.objectContaining({ tentative: true })]);
    expect(layoutFamilyTree([], []).groups).toEqual([]);
  });
});
