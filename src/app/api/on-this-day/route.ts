import { connection } from "next/server";

import { parseMonthDay } from "@/lib/history/month-day";
import { getDb } from "@/server/db/client";
import { getOnThisDay } from "@/server/history/evidence";
import { clientKey, createRateLimiter } from "@/server/rate-limit";

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

/** Verified events on a day of the year, e.g. ?date=10-09. The browser knows which day it is. */
export async function GET(request: Request) {
  await connection();
  const limit = limiter.check(clientKey(request.headers));
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }
  const day = parseMonthDay(new URL(request.url).searchParams.get("date"));
  if (!day) return Response.json({ error: "Unknown day" }, { status: 400 });
  const entries = await getOnThisDay(getDb(), day.month, day.day);
  return Response.json({ entries }, { headers: { "Cache-Control": "no-store" } });
}
