import { siteConfig } from "@/config/site";
import { optedOut } from "@/lib/analytics/privacy";
import { analyticsEnabled, countVisit, type Visit } from "@/server/analytics/counts";
import { getDb } from "@/server/db/client";
import { createLogger } from "@/server/logger";
import { clientKey, createRateLimiter } from "@/server/rate-limit";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const log = createLogger("analytics");

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Adds one to today's totals for a public page. The answer is the same whether or not anything
 * was counted, and nothing about the visitor is stored. The address is used in memory for the
 * rate limit only.
 */
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return done();
  if (!analyticsEnabled() || optedOut(request.headers)) return done();
  if (/bot|crawl|spider|slurp|preview/i.test(request.headers.get("user-agent") ?? ""))
    return done();
  if (!limiter.check(clientKey(request.headers)).allowed) return done();
  const text = await request.text();
  if (text.length > 1_000) return done();
  try {
    const visit = JSON.parse(text) as Visit | null;
    if (visit && typeof visit === "object")
      await countVisit(getDb(), visit, new URL(siteConfig.url).hostname);
  } catch (error) {
    if (!(error instanceof SyntaxError))
      log.warn("visit not counted", { error: error instanceof Error ? error.name : "unknown" });
  }
  return done();
}
