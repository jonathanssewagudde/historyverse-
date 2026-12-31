import "server-only";

import { addCount } from "@/server/analytics/counts";
import { getDb, isDatabaseConfigured } from "@/server/db/client";
import { createLogger } from "@/server/logger";

const log = createLogger("server");

/** Addresses in messages may carry credentials (a database URL, a signed link). */
const withoutAddresses = (text: string) => text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>");

export async function reportServerError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath: string; routeType: string },
): Promise<void> {
  const known = error instanceof Error ? error : null;
  log.error("unhandled error", {
    name: known?.name ?? typeof error,
    message: known ? withoutAddresses(known.message).slice(0, 500) : undefined,
    digest: (error as { digest?: unknown } | null)?.digest,
    method: request.method,
    path: request.path.split("?")[0],
    route: context.routePath,
    type: context.routeType,
    stack: known?.stack ? withoutAddresses(known.stack).split("\n").slice(1, 8) : undefined,
  });
  if (!isDatabaseConfigured()) return;
  // The database may be the very thing that failed; the log line above is already written.
  await addCount(getDb(), "ERROR", context.routePath || "unknown").catch(() => {});
}
