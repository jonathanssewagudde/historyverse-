import "server-only";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/server/env";
import { assistantSpentUsd, monthlyCommittedUsd } from "@/server/jobs/service";

/**
 * Money for Ask History. A reader's question may cost money only inside two limits an
 * administrator sets: ASSISTANT_DAILY_BUDGET_USD and AI_MONTHLY_BUDGET_USD. Both default to 0.
 * The highest possible cost is reserved first, one question at a time, so that many questions at
 * once cannot overshoot a limit together.
 */
export interface Limits {
  dailyUsd: number;
  monthlyUsd: number;
}

export function assistantLimits(): Limits {
  const { env } = getServerEnv();
  return { dailyUsd: env.ASSISTANT_DAILY_BUDGET_USD, monthlyUsd: env.AI_MONTHLY_BUDGET_USD };
}

export async function reserveSpend(
  db: PrismaClient,
  input: { model: string; estimateUsd: number },
  limits: Limits = assistantLimits(),
  now = new Date(),
): Promise<string | null> {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('assistant-budget'))`;
    const today = await assistantSpentUsd(tx, dayStart);
    if (today + input.estimateUsd > limits.dailyUsd) return null;
    const month = await monthlyCommittedUsd(tx, now);
    if (month + input.estimateUsd > limits.monthlyUsd) return null;
    const row = await tx.assistantUsage.create({
      data: { model: input.model, estimateUsd: new Prisma.Decimal(input.estimateUsd) },
    });
    return row.id;
  });
}

/** Replace a reservation by what the answer really cost. */
export async function settleSpend(db: PrismaClient, id: string, actualUsd: number) {
  await db.assistantUsage.update({
    where: { id },
    data: { actualUsd: new Prisma.Decimal(actualUsd.toFixed(6)), settledAt: new Date() },
  });
}
