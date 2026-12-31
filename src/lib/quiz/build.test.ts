import { describe, expect, it } from "vitest";

import { buildQuiz, seeded, type QuizFact } from "./build";

const fact = (id: string, year: number, statement = `Event ${id} happens.`): QuizFact => ({
  id,
  statement,
  when: `1 May ${year}`,
  year,
  yearLabel: String(year),
  href: null,
  source: "A book",
});
const facts = [1420, 1844, 1862, 1890, 1900, 1962, 1966, 1993].map((y, i) => fact(`e${i}`, y));

describe("buildQuiz", () => {
  it("only offers years and events that are real facts, with one right answer", () => {
    for (let seed = 0; seed < 50; seed++) {
      const quiz = buildQuiz(facts, seeded(seed));
      expect(quiz.length).toBeGreaterThanOrEqual(4);
      expect(new Set(quiz.map((q) => q.id)).size).toBe(quiz.length);
      for (const q of quiz) {
        const ids = q.options.map((o) => o.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain(q.answer);
        if (q.kind === "year") {
          expect(ids).toHaveLength(4);
          expect(facts.map((f) => String(f.year))).toEqual(expect.arrayContaining(ids));
          expect(facts.find((f) => `year-${f.id}` === q.id)!.year).toBe(Number(q.answer));
        } else {
          const years = ids.map((id) => facts.find((f) => f.id === id)!.year);
          expect(facts.find((f) => f.id === q.answer)!.year).toBe(Math.min(...years));
          expect(new Set(years).size).toBe(3);
        }
      }
    }
  });

  it("never asks about a statement that gives the year away", () => {
    const quiz = buildQuiz([...facts, fact("x", 1955, "The 1955 agreement.")], seeded(1));
    expect(quiz.some((q) => q.id.endsWith("-x"))).toBe(false);
    expect(JSON.stringify(quiz)).not.toContain("The 1955 agreement");
  });

  it("makes no quiz from too few years", () => {
    expect(buildQuiz(facts.slice(0, 3), seeded(1))).toEqual([]);
    expect(
      buildQuiz(
        [1, 2, 3, 4].map((n) => fact(`s${n}`, 1900)),
        seeded(1),
      ),
    ).toEqual([]);
  });
});
