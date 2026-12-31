"use server";

import { headers } from "next/headers";

import { optedOut } from "@/lib/analytics/privacy";
import { addCount, analyticsEnabled } from "@/server/analytics/counts";
import { ask, type Answer } from "@/server/assistant/ask";
import { getDb } from "@/server/db/client";
import { createLogger } from "@/server/logger";
import { clientKey, createRateLimiter } from "@/server/rate-limit";

export type AskState = { answer: Answer | null; message: string | null } | null;

const questions = createRateLimiter({ limit: 10, windowMs: 60_000 });
/** AI-written answers per visitor and day; after that, passages only. */
const written = createRateLimiter({ limit: 20, windowMs: 24 * 60 * 60_000 });

/** Questions travel in the request body and are neither stored nor logged. How it was answered is
 * counted, without the question. */
export async function askAction(_prev: AskState, formData: FormData): Promise<AskState> {
  const question = String(formData.get("question") ?? "").trim();
  if (question.length < 3) return { answer: null, message: "Please write a question first." };
  if (question.length > 300)
    return { answer: null, message: "Please keep the question under 300 characters." };
  const visitor = await headers();
  const key = clientKey(visitor);
  const limit = questions.check(key);
  if (!limit.allowed)
    return {
      answer: null,
      message: `That is a lot of questions at once. Please wait ${limit.retryAfterSeconds} seconds.`,
    };
  try {
    const answer = await ask(getDb(), question, { allowModel: written.check(key).allowed });
    if (analyticsEnabled() && !optedOut(visitor))
      await addCount(getDb(), "ASK", answer.mode).catch(() => {});
    return { answer, message: null };
  } catch (error) {
    createLogger("assistant").error("ask failed", {
      error: error instanceof Error ? error.name : "error",
    });
    return { answer: null, message: "Something went wrong on our side. Please try again." };
  }
}
