import { cookies } from "next/headers";
import { connection } from "next/server";

import { hasPermission } from "@/lib/auth/roles";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createLogger } from "@/server/logger";
import {
  completeConnect,
  getYouTube,
  OAUTH_STATE_COOKIE,
  YouTubeError,
} from "@/server/youtube/channel";

const log = createLogger("youtube.oauth");

/** Back to YouTube Studio with a result code (never free text, which a crafted link could forge). */
const back = (result: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: `/admin/youtube?youtube=${result}`, "Cache-Control": "no-store" },
  });

/**
 * Google redirects here after the consent screen. The answer is only accepted from the signed-in
 * Super Administrator who started it, in the same browser (signed state cookie).
 */
export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const jar = await cookies();
  const cookie = jar.get(OAUTH_STATE_COOKIE)?.value;
  jar.delete({ name: OAUTH_STATE_COOKIE, path: "/api/youtube/oauth" });

  const user = await getCurrentUser();
  if (!user) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/sign-in?next=%2Fadmin%2Fyoutube", "Cache-Control": "no-store" },
    });
  }
  if (!hasPermission(user.role, "integration:manage")) return back("forbidden");
  // The administrator pressed "Cancel" on Google's screen, or Google refused.
  if (url.searchParams.get("error")) return back("denied");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return back("state");
  try {
    await completeConnect(getDb(), user, getYouTube(), { code, state, cookie });
    return back("connected");
  } catch (error) {
    if (error instanceof YouTubeError && error.code) return back(error.code);
    log.warn("youtube connection failed", {
      error: error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "<url>") : "unknown",
    });
    return back("failed");
  }
}
