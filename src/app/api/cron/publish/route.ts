import { timingSafeEqual } from "node:crypto";

import { revalidateTag } from "next/cache";

import { runMaintenance } from "@/server/analytics/counts";
import { tags } from "@/server/content/public";
import { runDuePublications } from "@/server/content/schedule";
import { getDb } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { createLogger } from "@/server/logger";
import { getStorage } from "@/server/storage";
import { getChannel, getYouTube } from "@/server/youtube/channel";
import { syncPendingVideos } from "@/server/youtube/videos";

const log = createLogger("cron");

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function authorized(request: Request, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer /, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Read back from YouTube the videos that are still processing or whose scheduled time came. */
async function checkYouTube() {
  const db = getDb();
  try {
    if (!(await getChannel(db))) return null;
    return await syncPendingVideos(db, getYouTube(), getStorage(), {
      playlistId: getServerEnv().env.YOUTUBE_PLAYLIST_ID ?? null,
    });
  } catch (error) {
    // YouTube being unconfigured or unreachable never blocks article publication.
    log.warn("youtube check skipped", {
      reason:
        error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "<url>") : "unknown",
    });
    return null;
  }
}

/**
 * Publishes approved, due articles, and records what YouTube reports for videos that were
 * processing or scheduled. Also deletes expired sessions and old counts. Call it from any scheduler (e.g. every 5 minutes):
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron/publish
 * Disabled (404) unless CRON_SECRET is configured.
 */
export async function POST(request: Request) {
  const secret = getServerEnv().env.CRON_SECRET;
  if (!secret) return json({ error: "Not found" }, 404);
  if (!authorized(request, secret)) return json({ error: "Unauthorized" }, 401);
  const run = await runDuePublications(getDb());
  for (const { slug } of run.published) revalidateTag(tags.article(slug), { expire: 0 });
  if (run.published.length > 0) revalidateTag(tags.articles, { expire: 0 });
  const maintenance = await runMaintenance(getDb()).catch((error: unknown) => {
    log.error("maintenance failed", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  });
  return json({ ...run, youtube: await checkYouTube(), maintenance });
}
