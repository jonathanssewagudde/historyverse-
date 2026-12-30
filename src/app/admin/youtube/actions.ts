"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { JobServiceError, retryJob } from "@/server/jobs/service";
import { ProviderUnavailableError } from "@/server/providers/contracts";
import { getStorage } from "@/server/storage";
import {
  beginConnect,
  disconnectChannel,
  getYouTube,
  OAUTH_STATE_COOKIE,
  YouTubeError,
} from "@/server/youtube/channel";
import { YouTubeApiError, YouTubeAuthError } from "@/server/youtube/client";
import {
  abandonUpload,
  makePrivate,
  prepareUpload,
  requestPublication,
  syncVideo,
} from "@/server/youtube/videos";
import { getServerEnv } from "@/server/env";

export type YouTubeState = { ok: boolean; message: string } | null;

function failure(error: unknown): { ok: false; message: string } {
  if (error instanceof ForbiddenError)
    return { ok: false, message: "You do not have permission to do that." };
  if (
    error instanceof YouTubeError ||
    error instanceof YouTubeAuthError ||
    error instanceof YouTubeApiError ||
    error instanceof ProviderUnavailableError ||
    error instanceof JobServiceError
  ) {
    // Messages never carry tokens; addresses are removed in case an API error quotes one.
    return { ok: false, message: error.message.replace(/https?:\/\/\S+/g, "<address>") };
  }
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

/** Send the Super Administrator to Google's consent screen. */
export async function connectYouTubeAction(_prev: YouTubeState): Promise<YouTubeState> {
  let url: string;
  try {
    const actor = await assertPermission("integration:manage");
    const { env } = getServerEnv();
    const started = beginConnect(actor, getYouTube());
    (await cookies()).set(OAUTH_STATE_COOKIE, started.cookie, {
      httpOnly: true,
      // Lax: the cookie must come back on Google's redirect, a top-level navigation.
      sameSite: "lax",
      secure: env.YOUTUBE_OAUTH_REDIRECT_URI?.startsWith("https://") ?? true,
      path: "/api/youtube/oauth",
      maxAge: started.maxAgeSeconds,
    });
    url = started.url;
  } catch (error) {
    return failure(error);
  }
  redirect(url as never);
}

export async function disconnectYouTubeAction(_prev: YouTubeState): Promise<YouTubeState> {
  try {
    const actor = await assertPermission("integration:manage");
    let provider = null;
    try {
      provider = getYouTube();
    } catch {
      // Not configured any more: the tokens are still forgotten here.
    }
    const { revoked } = await disconnectChannel(getDb(), actor, provider);
    refresh();
    return {
      ok: true,
      message: revoked
        ? "Disconnected. The access was revoked at Google."
        : "Disconnected here, but Google could not be told. Remove the app under “Third-party apps” in the Google account.",
    };
  } catch (error) {
    return failure(error);
  }
}

/** Every decision about a YouTube video, by `intent`. */
export async function youtubeAction(
  _prev: YouTubeState,
  formData: FormData,
): Promise<YouTubeState> {
  const intent = text(formData, "intent");
  const db = getDb();
  try {
    switch (intent) {
      case "upload": {
        const actor = await assertPermission("youtube:upload");
        const { queued, omittedSources } = await prepareUpload(db, getStorage(), actor, {
          renderId: text(formData, "renderId"),
          title: text(formData, "title"),
          intro: text(formData, "intro"),
          tags: text(formData, "tags").split(","),
          disclose: formData.get("disclose") === "yes",
        });
        refresh();
        return {
          ok: true,
          message: `${queued ? "Private upload queued." : "Private upload saved; it starts when a worker is available."}${
            omittedSources > 0
              ? ` ${omittedSources} source(s) did not fit in the description; they remain in the article.`
              : ""
          }`,
        };
      }
      case "abandon": {
        const actor = await assertPermission("youtube:upload");
        await abandonUpload(db, actor, text(formData, "videoId"));
        refresh();
        return { ok: true, message: "Upload abandoned. The render can be sent again." };
      }
      case "retry": {
        const actor = await assertPermission("youtube:upload");
        const job = await db.productionJob.findFirst({
          where: {
            type: "YOUTUBE_UPLOAD",
            input: { path: ["youtubeVideoId"], equals: text(formData, "videoId") },
          },
          orderBy: { createdAt: "desc" },
        });
        if (!job) return { ok: false, message: "Nothing to try again." };
        await retryJob(db, actor, job.id);
        refresh();
        return {
          ok: true,
          message: "Trying again; the upload continues where YouTube says it stopped.",
        };
      }
      case "check": {
        await assertPermission("youtube:upload");
        const { state, notes } = await syncVideo(
          db,
          getYouTube(),
          getStorage(),
          text(formData, "videoId"),
          {
            playlistId: getServerEnv().env.YOUTUBE_PLAYLIST_ID ?? null,
          },
        );
        refresh();
        if (notes.length > 0) return { ok: false, message: notes.join(" ") };
        return {
          ok: true,
          message: state
            ? `YouTube reports: ${state.privacyStatus}, ${state.processingStatus === "succeeded" || state.uploadStatus === "processed" ? "processed" : "still processing"}.`
            : "Not on YouTube yet.",
        };
      }
      case "publish": {
        const actor = await assertPermission("youtube:publish");
        const when = text(formData, "when");
        const { queued } = await requestPublication(db, actor, text(formData, "videoId"), {
          privacy: text(formData, "privacy") === "UNLISTED" ? "UNLISTED" : "PUBLIC",
          // The field is a UTC date and time.
          when: text(formData, "timing") === "later" ? new Date(`${when}:00Z`) : null,
          confirmed: formData.get("confirmed") === "yes",
        });
        refresh();
        return {
          ok: true,
          message: queued
            ? "Approved. YouTube is being told now."
            : "Approved. It is sent to YouTube when a worker is available.",
        };
      }
      case "make_private": {
        const actor = await assertPermission("youtube:publish");
        await makePrivate(db, getYouTube(), actor, text(formData, "videoId"));
        refresh();
        return { ok: true, message: "The video is private again." };
      }
      default:
        return { ok: false, message: "Unknown action." };
    }
  } catch (error) {
    return failure(error);
  }
}
