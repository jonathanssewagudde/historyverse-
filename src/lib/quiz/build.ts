/**
 * Quiz questions made from verified facts. Nothing is written by a model: questions, right
 * answers and wrong answers all come from facts already on the timeline, so a wrong option is
 * always the true date of something else.
 */
export interface QuizFact {
  id: string;
  /** The event as a statement, e.g. "Uganda becomes independent." */
  statement: string;
  /** Its date as shown to readers. */
  when: string;
  /** Astronomical year. */
  year: number;
  yearLabel: string;
  href: string | null;
  source: string | null;
}

export interface QuizQuestion {
  id: string;
  kind: "year" | "first";
  /** The event asked about ("year" questions only). */
  statement: string | null;
  options: { id: string; label: string }[];
  answer: string;
  explanation: string;
  href: string | null;
  source: string | null;
}

export const MIN_FACTS = 4;
const MAX_QUESTIONS = 8;

/** Small seeded generator (mulberry32), so a quiz can be repeated in tests. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The statement must not give the year away. */
const tellsYear = (f: QuizFact) => /\d{3,4}/.test(f.statement);

/** Enough different years for four options, and at least one event that hides its own year. */
export const canQuiz = (facts: QuizFact[]) =>
  new Set(facts.map((f) => f.year)).size >= MIN_FACTS && facts.some((f) => !tellsYear(f));

export function buildQuiz(facts: QuizFact[], random: () => number): QuizQuestion[] {
  const labels = new Map(facts.map((f) => [f.year, f.yearLabel]));
  if (!canQuiz(facts)) return [];
  const trim = (s: string) => s.replace(/\.$/, "");
  const explain = (f: QuizFact) => `${trim(f.statement)}: ${f.when}.`;

  const years = shuffle(
    facts.filter((f) => !tellsYear(f)),
    random,
  ).map((f): QuizQuestion => {
    // The nearest other years make a fair question.
    const others = [...labels.keys()]
      .filter((y) => y !== f.year)
      .sort((a, b) => Math.abs(a - f.year) - Math.abs(b - f.year))
      .slice(0, 3);
    return {
      id: `year-${f.id}`,
      kind: "year",
      statement: trim(f.statement),
      options: [f.year, ...others]
        .sort((a, b) => a - b)
        .map((y) => ({ id: String(y), label: labels.get(y)! })),
      answer: String(f.year),
      explanation: explain(f),
      href: f.href,
      source: f.source,
    };
  });

  const orders: QuizQuestion[] = [];
  const pool = shuffle(
    facts.filter((f) => !tellsYear(f)),
    random,
  );
  while (pool.length >= 3) {
    const trio: QuizFact[] = [];
    for (let i = 0; i < pool.length && trio.length < 3;) {
      if (trio.some((t) => t.year === pool[i]!.year)) i += 1;
      else trio.push(...pool.splice(i, 1));
    }
    if (trio.length < 3) break;
    const first = trio.reduce((a, b) => (a.year < b.year ? a : b));
    orders.push({
      id: `first-${first.id}`,
      kind: "first",
      statement: null,
      options: trio.map((f) => ({ id: f.id, label: trim(f.statement) })),
      answer: first.id,
      explanation: explain(first),
      href: first.href,
      source: first.source,
    });
  }

  // About one in three asks for the order; no fact is the answer twice.
  const chosen = orders.slice(0, 2);
  const used = new Set(chosen.map((q) => q.id.replace(/^first-/, "")));
  chosen.push(
    ...years
      .filter((q) => !used.has(q.id.replace(/^year-/, "")))
      .slice(0, MAX_QUESTIONS - chosen.length),
  );
  return shuffle(chosen, random);
}
