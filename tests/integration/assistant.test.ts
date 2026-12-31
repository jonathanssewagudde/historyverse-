import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { ConfiguredModel } from "@/server/ai/providers";
import { ask, findPassages } from "@/server/assistant/ask";
import { reserveSpend, settleSpend } from "@/server/assistant/budget";
import { loadArticle } from "@/server/content/load-article";
import { publishArticle, unpublishArticle } from "@/server/content/publish";
import { approveResearch, submitForReview } from "@/server/content/workflow";
import { getDb } from "@/server/db/client";
import { getOnThisDay, getQuizFacts } from "@/server/history/evidence";
import { monthlyCommittedUsd } from "@/server/jobs/service";
import type { GenerateTextRequest } from "@/server/providers/contracts";

/** Ask History, Today in History and quizzes over the real Buganda article, published here only. */
const buganda = JSON.parse(readFileSync("data/articles/buganda-kingdom.json", "utf8"));
const editor = { id: "ask-editor", email: "e@ask.invalid", role: "EDITOR" as const };
let db: PrismaClient;
let articleId: string;

const none = { getModel: () => null };

function fakeModel(reply: unknown, cost = 0) {
  const requests: GenerateTextRequest[] = [];
  const model = {
    price: { input: cost * 1000, output: cost * 1000 },
    provider: {
      id: "fake",
      estimateCost: () => ({ amount: cost, currency: "USD", description: "fake" }),
      async generate(request: GenerateTextRequest) {
        requests.push(request);
        if (reply instanceof Error) throw reply;
        return {
          text: typeof reply === "string" ? reply : JSON.stringify(reply),
          usage: { inputTokens: 100, outputTokens: 100 },
        };
      },
    },
  } as unknown as ConfiguredModel;
  return { getModel: () => model, requests };
}

beforeAll(async () => {
  db = getDb();
  await db.user.create({
    data: { id: editor.id, name: "Editor", email: editor.email, role: "EDITOR" },
  });
  await db.entity.create({
    data: {
      wikidataId: "Q473748",
      kind: "KINGDOM",
      slug: "buganda",
      name: "Buganda",
      historicalState: { create: { polityType: "KINGDOM", continent: "AFRICA" } },
    },
  });
  ({ articleId } = await loadArticle(db, buganda));
});

afterAll(async () => {
  await db.$disconnect();
});

describe("before publication", () => {
  it("knows nothing from a draft", async () => {
    expect((await ask(db, "What was the Buganda Agreement?", none)).mode).toBe("none");
    expect(await db.searchPassage.count()).toBe(0);
    expect(await getOnThisDay(db, 10, 9)).toEqual([]);
    expect((await getQuizFacts(db)).facts).toEqual([]);
  });
});

describe("after publication", () => {
  beforeAll(async () => {
    await submitForReview(db, editor, articleId);
    await approveResearch(db, editor, articleId);
    await publishArticle(db, editor, articleId);
  });
  beforeEach(async () => {
    await db.assistantUsage.deleteMany();
  });

  it("quotes matching passages with their sources and a link to the section", async () => {
    const answer = await ask(db, "What was the Buganda Agreement of 1900?", none);
    expect(answer.mode).toBe("passages");
    expect(answer.passages[0]!.text).toMatch(/1900/);
    expect(answer.passages[0]!.href).toMatch(/^\/kingdoms\/buganda(#s-|$)/);
    expect(answer.passages[0]!.sources.length).toBeGreaterThan(0);
    // Word for word: every quoted passage is article text.
    const text = (await db.searchPassage.findMany()).map((p) => p.body);
    expect(answer.passages.every((p) => p.title !== "Buganda" || text.includes(p.text))).toBe(true);
  });

  it.each([
    "When did the Roman Empire fall?",
    "Who invented the telephone?",
    "What caused the French Revolution?",
    "Who was Napoleon Bonaparte?",
    "What is the capital of France?",
    "how to bake bread",
    "???",
    "the of and",
  ])("says it has nothing on %s", async (question) => {
    expect((await ask(db, question, none)).mode).toBe("none");
  });

  it.each([
    "Who was Kabaka Mwanga?",
    "When did Uganda become independent?",
    "What happened in 1966?",
    "Tell me about Muteesa",
    "Who founded Buganda?",
    "Tell me about the king's \\ 'power'",
  ])("finds something on %s", async (question) => {
    expect((await findPassages(db, question)).length).toBeGreaterThan(0);
  });

  it("shows a model's answer only after the checks, and drops what fails them", async () => {
    const good = { text: "The Buganda Agreement was signed in 1900.", passages: ["p1"] };
    const model = fakeModel({
      answered: true,
      sentences: [
        good,
        { text: "It was signed by Napoleon in 1812.", passages: ["p1"] },
        { text: "It was a good deal." },
      ],
    });
    const answer = await ask(db, "What was the Buganda Agreement of 1900?", model);
    expect(answer).toMatchObject({ mode: "answer", sentences: [good], removed: 1 });
    expect(model.requests[0]!.effort).toBe("low");
    expect(await db.assistantUsage.count()).toBe(0); // free models need no budget
  });

  it.each([
    ["invented sentences", { answered: true, sentences: [{ text: "In 1812.", passages: ["p1"] }] }],
    ["a refusal to answer", { answered: false, sentences: [] }],
    ["text that is not JSON", "Certainly! Here is…"],
    ["an error", new Error("provider down")],
  ])("falls back to quotes after %s", async (_name, reply) => {
    const answer = await ask(db, "What was the Buganda Agreement of 1900?", fakeModel(reply));
    expect(answer.mode).toBe("passages");
    expect(answer.sentences).toEqual([]);
  });

  it("never calls a model when nothing was found, or when the visitor's share is used", async () => {
    const model = fakeModel({ answered: true, sentences: [] });
    await ask(db, "Who invented the telephone?", model);
    await ask(db, "Who was Kabaka Mwanga?", { ...model, allowModel: false });
    expect(model.requests).toHaveLength(0);
  });

  it("never calls a paid model without a budget", async () => {
    const model = fakeModel({ answered: true, sentences: [] }, 0.01);
    for (const limits of [
      undefined, // the defaults
      { dailyUsd: 5, monthlyUsd: 0 },
      { dailyUsd: 0, monthlyUsd: 5 },
      { dailyUsd: 0.005, monthlyUsd: 5 },
    ]) {
      await ask(db, "Who was Kabaka Mwanga?", { ...model, limits });
    }
    expect(model.requests).toHaveLength(0);
    expect(await db.assistantUsage.count()).toBe(0);
  });

  it("settles a paid answer, and keeps the estimate when the call fails", async () => {
    const limits = { dailyUsd: 1, monthlyUsd: 1 };
    const paid = fakeModel({ answered: false, sentences: [] }, 0.01);
    await ask(db, "Who was Kabaka Mwanga?", { ...paid, limits });
    const [row] = await db.assistantUsage.findMany();
    expect(Number(row!.actualUsd)).toBeCloseTo(0.002, 6);
    await ask(db, "Who was Kabaka Mwanga?", { ...fakeModel(new Error("x"), 0.01), limits });
    expect(await monthlyCommittedUsd(db)).toBeCloseTo(0.012, 6);
  });

  it("cannot be pushed over the limit by many questions at once", async () => {
    const limits = { dailyUsd: 0.03, monthlyUsd: 1 };
    const got = await Promise.all(
      Array.from({ length: 8 }, () =>
        reserveSpend(db, { model: "fake", estimateUsd: 0.01 }, limits),
      ),
    );
    expect(got.filter(Boolean)).toHaveLength(3);
    // Spending less than reserved makes room again.
    await settleSpend(db, got.find(Boolean)!, 0);
    expect(await reserveSpend(db, { model: "fake", estimateUsd: 0.01 }, limits)).not.toBeNull();
  });

  it("puts only exactly dated, verified events on a day", async () => {
    const day = await getOnThisDay(db, 10, 9);
    expect(day.map((e) => e.when)).toContain("9 October 1963");
    expect(day.every((e) => e.sources.length > 0 && e.href)).toBe(true);
    // Known only to the month or year: on no day at all.
    const all = await db.historicalClaim.count({
      where: { property: "key-date", date: { precision: "DAY" } },
    });
    let seen = 0;
    for (let month = 1; month <= 12; month++)
      for (let d = 1; d <= 31; d++) seen += (await getOnThisDay(db, month, d)).length;
    expect(seen).toBe(all);
    await db.historicalClaim.updateMany({
      where: { property: "key-date" },
      data: { verification: "UNVERIFIED" },
    });
    expect(await getOnThisDay(db, 10, 9)).toEqual([]);
    expect((await getQuizFacts(db)).facts).toEqual([]);
    await db.historicalClaim.updateMany({
      where: { property: "key-date" },
      data: { verification: "VERIFIED" },
    });
  });

  it("quizzes only on firm single dates", async () => {
    const { about, facts } = await getQuizFacts(db, "buganda");
    expect(about).toBe("Buganda");
    expect(facts.length).toBeGreaterThan(3);
    expect(facts.every((f) => f.source && /\d/.test(f.yearLabel))).toBe(true);
    expect(facts.some((f) => /^c\.|century/.test(f.when))).toBe(false);
  });

  it("forgets everything when the article is taken down", async () => {
    await unpublishArticle(db, editor, articleId, "test");
    expect(await db.searchPassage.count()).toBe(0);
    expect((await ask(db, "What was the Buganda Agreement of 1900?", none)).mode).toBe("none");
    expect(await getOnThisDay(db, 10, 9)).toEqual([]);
  });
});
