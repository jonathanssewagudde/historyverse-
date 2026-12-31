import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import {
  answerJsonSchema,
  buildAnswerPrompt,
  checkAnswer,
  contentWords,
  coverage,
  MAX_QUESTION,
  parseModelAnswer,
  termQuery,
  type AnswerPassage,
  type AnswerSentence,
} from "@/lib/assistant/answer";
import type { PassageSource } from "@/lib/search/passages";
import { costUsd } from "@/server/ai/pricing";
import { getLanguageModel, type ConfiguredModel } from "@/server/ai/providers";
import { getTimeline } from "@/server/history/evidence";
import { createLogger } from "@/server/logger";
import { ProviderUnavailableError, type GenerateTextRequest } from "@/server/providers/contracts";
import { assistantLimits, reserveSpend, settleSpend, type Limits } from "./budget";

const log = createLogger("assistant");
const MAX_PASSAGES = 5;
/** Below this share of the question's meaning, a passage is about something else. */
const MIN_COVERAGE = 0.45;
const ANSWER_TOKENS = 3_000;

export interface Answer {
  /** "answer": written by a model and checked. "passages": quoted only. "none": nothing found. */
  mode: "answer" | "passages" | "none";
  question: string;
  sentences: AnswerSentence[];
  passages: AnswerPassage[];
  /** Sentences the checks removed. */
  removed: number;
}

type Candidate = Omit<AnswerPassage, "id"> & { matched: string[]; rank: number };

/**
 * The passages and verified facts that best cover a question, or none. Only published articles
 * are in the passage index, and only verified, cited facts are on the timeline.
 */
export async function findPassages(db: PrismaClient, question: string): Promise<AnswerPassage[]> {
  const words = contentWords(question);
  const terms = (
    await db.$queryRaw<{ lexeme: string }[]>`
      SELECT "lexeme" FROM unnest(to_tsvector('english', hv_unaccent(${words})))`
  ).map((t) => t.lexeme);
  if (terms.length === 0) return [];
  const queries = terms.map(termQuery);

  const rows = await db.$queryRaw<
    {
      title: string;
      heading: string | null;
      sectionId: string | null;
      path: string;
      body: string;
      sources: PassageSource[];
      matched: string[];
      rank: number;
    }[]
  >`
    WITH q AS (
      SELECT ${queries.join(" | ")}::tsquery AS "query"
    )
    SELECT p."title", p."heading", p."sectionId", p."path", p."body", p."sources",
           ARRAY(SELECT t."term" FROM unnest(${terms}::text[], ${queries}::text[]) AS t("term", "query")
                  WHERE p."searchVector" @@ t."query"::tsquery) AS "matched",
           ts_rank_cd(p."searchVector", q."query", 1)::float8 AS "rank"
      FROM "search_passages" p
      JOIN "articles" a ON a."id" = p."articleId"
           AND a."status" IN ('PUBLISHED', 'UPDATED') AND a."deletedAt" IS NULL
      CROSS JOIN q
     WHERE p."searchVector" @@ q."query"
     ORDER BY "rank" DESC LIMIT 200`;
  const frequencies = await db.$queryRaw<{ term: string; n: number }[]>`
    SELECT t."term", count(p."id")::int AS "n"
      FROM unnest(${terms}::text[], ${queries}::text[]) AS t("term", "query")
      LEFT JOIN "search_passages" p ON p."searchVector" @@ t."query"::tsquery
     GROUP BY t."term"`;
  const total = await db.searchPassage.count();

  const candidates: Candidate[] = rows.map((r) => ({
    title: r.title,
    heading: r.heading,
    text: r.body,
    href: r.sectionId ? `${r.path}#s-${r.sectionId}` : r.path,
    sources: r.sources,
    matched: r.matched,
    rank: r.rank,
  }));

  // Verified facts from the timeline: "Muteesa I: 1837 – 19 October 1884".
  const { items } = await getTimeline(db);
  const facts = items.map((i) => ({
    item: i,
    text: `${i.title.replace(/\.$/, "")}: ${i.when}${i.certainty ? ` (${i.certainty})` : ""}.`,
  }));
  const factMatches = facts.length
    ? await db.$queryRaw<{ i: number; matched: string[] }[]>`
        SELECT f."i"::int AS "i",
               ARRAY(SELECT t."term" FROM unnest(${terms}::text[], ${queries}::text[]) AS t("term", "query")
                      WHERE to_tsvector('english', hv_unaccent(f."text")) @@ t."query"::tsquery) AS "matched"
          FROM unnest(${facts.map((f) => f.text)}::text[]) WITH ORDINALITY AS f("text", "i")`
    : [];
  const frequency = new Map(frequencies.map((f) => [f.term, f.n]));
  for (const { i, matched } of factMatches) {
    for (const t of matched) frequency.set(t, (frequency.get(t) ?? 0) + 1);
    if (matched.length === 0) continue;
    const fact = facts[i - 1]!;
    // Key dates are part of their article, whose passages say more.
    if (fact.item.kind === "event" && fact.item.href) continue;
    candidates.push({
      title: "Verified timeline",
      heading: null,
      text: fact.text,
      href: fact.item.href ?? "/timeline",
      sources: fact.item.sources,
      matched,
      rank: 0,
    });
  }

  const size = total + facts.length;
  return candidates
    .map((c) => ({ ...c, score: coverage(terms, new Set(c.matched), frequency, size) }))
    .filter((c) => c.score >= MIN_COVERAGE)
    .sort((a, b) => b.score - a.score || b.rank - a.rank)
    .slice(0, MAX_PASSAGES)
    .map(({ title, heading, text, href, sources }, i) => ({
      id: `p${i + 1}`,
      title,
      heading,
      text,
      href,
      sources,
    }));
}

function configuredModel(): ConfiguredModel | null {
  try {
    return getLanguageModel();
  } catch (error) {
    if (error instanceof ProviderUnavailableError) return null;
    throw error;
  }
}

export interface AskOptions {
  getModel?: () => ConfiguredModel | null;
  limits?: Limits;
  /** False when this visitor has used up their share of AI answers for now. */
  allowModel?: boolean;
}

/**
 * Answer a question. With no model configured, no budget left, a failing model or an answer that
 * does not survive the checks, the reader gets the passages themselves, never an unchecked answer.
 */
export async function ask(
  db: PrismaClient,
  rawQuestion: string,
  options: AskOptions = {},
): Promise<Answer> {
  const question = rawQuestion.trim().replace(/\s+/g, " ").slice(0, MAX_QUESTION);
  const passages = await findPassages(db, question);
  const quoted: Answer = {
    mode: passages.length > 0 ? "passages" : "none",
    question,
    sentences: [],
    passages,
    removed: 0,
  };
  if (passages.length === 0 || options.allowModel === false) return quoted;
  const model = (options.getModel ?? configuredModel)();
  if (!model) return quoted;

  const { system, user } = buildAnswerPrompt(question, passages);
  const request: GenerateTextRequest = {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    maxOutputTokens: ANSWER_TOKENS,
    jsonSchema: answerJsonSchema as unknown as Record<string, unknown>,
    effort: "low",
  };
  const estimateUsd = model.provider.estimateCost(request).amount;
  let reservation: string | null = null;
  if (estimateUsd > 0) {
    reservation = await reserveSpend(
      db,
      { model: model.provider.id, estimateUsd },
      options.limits ?? assistantLimits(),
    );
    if (!reservation) return quoted;
  }
  try {
    const result = await model.provider.generate(request, AbortSignal.timeout(45_000));
    if (reservation && result.usage) {
      await settleSpend(
        db,
        reservation,
        costUsd(model.price, result.usage.inputTokens, result.usage.outputTokens),
      );
    }
    const parsed = parseModelAnswer(result.text);
    if (!parsed) return quoted;
    const { kept, removed } = checkAnswer(parsed, passages);
    if (removed.length > 0)
      log.info("sentences removed", {
        count: removed.length,
        reasons: removed.map((r) => r.reason),
      });
    if (kept.length === 0) return { ...quoted, removed: removed.length };
    return { mode: "answer", question, sentences: kept, passages, removed: removed.length };
  } catch (error) {
    // The reservation stays at its estimate: a failed call may still have been billed.
    log.warn("model failed; quoting passages instead", {
      error: error instanceof Error ? error.name : "error",
    });
    return quoted;
  }
}
