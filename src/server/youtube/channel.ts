import "server-only";

import { randomBytes } from "node:crypto";

import type { PrismaClient, YouTubeChannel } from "@/generated/prisma/client";
import { hasPermission, type Role } from "@/lib/auth/roles";
import { recordAudit } from "@/server/audit";
import { open, seal, sign, verifySigned } from "@/server/crypto/secret-box";
import { getServerEnv, type ServerEnv } from "@/server/env";
import {
  ProviderUnavailableError,
  type VideoPublishingProvider,
} from "@/server/providers/contracts";
import { createYouTubeClient, YouTubeAuthError, YOUTUBE_SCOPES, youtubeEndpoints } from "./client";

type Actor = { id: string; email?: string | null; role: Role };

export type ConnectFailure = "state" | "expired" | "no_refresh" | "scopes" | "other_channel";

export class YouTubeError extends Error {
  constructor(
    message: string,
    /** Why connecting failed, for the message shown after Google redirects back. */
    readonly code?: ConnectFailure,
  ) {
    super(message);
    this.name = "YouTubeError";
  }
}

/** The configured YouTube client, or ProviderUnavailableError naming what is missing. */
export function getYouTube(env: ServerEnv = getServerEnv().env): VideoPublishingProvider {
  if (env.INTEGRATIONS_DISABLED.includes("youtube")) {
    throw new ProviderUnavailableError(
      "youtube",
      "YouTube is switched off (INTEGRATIONS_DISABLED).",
    );
  }
  const missing = (
    [
      "YOUTUBE_OAUTH_CLIENT_ID",
      "YOUTUBE_OAUTH_CLIENT_SECRET",
      "YOUTUBE_OAUTH_REDIRECT_URI",
    ] as const
  ).filter((k) => !env[k]);
  if (missing.length > 0) {
    throw new ProviderUnavailableError("youtube", `${missing.join(", ")} not set.`);
  }
  if (!env.AUTH_SECRET) {
    throw new ProviderUnavailableError("youtube", "AUTH_SECRET is needed to encrypt the tokens.");
  }
  return createYouTubeClient({
    clientId: env.YOUTUBE_OAUTH_CLIENT_ID!,
    clientSecret: env.YOUTUBE_OAUTH_CLIENT_SECRET!,
    redirectUri: env.YOUTUBE_OAUTH_REDIRECT_URI!,
    endpoints: youtubeEndpoints(env.YOUTUBE_TEST_ORIGIN),
  });
}

export function getYouTubeStatus(env: ServerEnv = getServerEnv().env) {
  try {
    getYouTube(env);
    return {
      ok: true as const,
      redirectUri: env.YOUTUBE_OAUTH_REDIRECT_URI!,
      /** Calls go to a local test server, not to YouTube. Shown prominently in the Studio. */
      testServer: env.YOUTUBE_TEST_ORIGIN ?? null,
      categoryId: env.YOUTUBE_CATEGORY_ID,
      playlistId: env.YOUTUBE_PLAYLIST_ID ?? null,
    };
  } catch (error) {
    return {
      ok: false as const,
      reason: error instanceof ProviderUnavailableError ? error.message : "Not available.",
    };
  }
}

export const OAUTH_STATE_COOKIE = "hv_youtube_oauth";
const STATE_MAX_AGE_MS = 10 * 60_000;

/**
 * Start connecting a channel: the address of Google's consent screen and the signed state to
 * keep in a cookie. The state ties the answer to this administrator and this browser.
 */
export function beginConnect(
  actor: Actor,
  provider: VideoPublishingProvider,
  env: ServerEnv = getServerEnv().env,
  now = Date.now(),
) {
  if (!hasPermission(actor.role, "integration:manage")) {
    throw new YouTubeError("Only Super Administrators connect the YouTube channel.");
  }
  const nonce = randomBytes(24).toString("base64url");
  const cookie = sign(env.AUTH_SECRET, `${nonce}.${actor.id}.${now}`);
  return { url: provider.authorizationUrl(nonce), cookie, maxAgeSeconds: STATE_MAX_AGE_MS / 1000 };
}

/** The connected channel, if any. There is one official channel. */
export function getChannel(db: PrismaClient) {
  return db.youTubeChannel.findFirst({
    where: { refreshTokenEnc: { not: null } },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Finish connecting after Google redirects back: check the state, exchange the code, make sure
 * every permission was granted, read the channel from YouTube itself and store the tokens sealed.
 */
export async function completeConnect(
  db: PrismaClient,
  actor: Actor,
  provider: VideoPublishingProvider,
  input: { code: string; state: string; cookie: string | undefined },
  env: ServerEnv = getServerEnv().env,
  now = Date.now(),
) {
  if (!hasPermission(actor.role, "integration:manage")) {
    throw new YouTubeError("Only Super Administrators connect the YouTube channel.");
  }
  const value = input.cookie ? verifySigned(env.AUTH_SECRET, input.cookie) : null;
  const [nonce, userId, startedAt] = value?.split(".") ?? [];
  if (!nonce || nonce !== input.state || userId !== actor.id) {
    throw new YouTubeError(
      "This sign-in did not start in this browser. Start again from the Studio.",
      "state",
    );
  }
  if (now - Number(startedAt) > STATE_MAX_AGE_MS) {
    throw new YouTubeError("The sign-in took too long. Start again.", "expired");
  }
  const tokens = await provider.exchangeCode(input.code);
  if (!tokens.refreshToken) {
    throw new YouTubeError(
      "Google did not return long-term access. Remove HISTORYVERSE under “Third-party apps” in the Google account, then connect again.",
      "no_refresh",
    );
  }
  const missing = YOUTUBE_SCOPES.filter((s) => !tokens.scopes.includes(s));
  if (missing.length > 0) {
    await provider.revoke(tokens.refreshToken).catch(() => undefined);
    throw new YouTubeError(
      "Not every permission was granted. Uploading, captions and publishing each need one; connect again and allow them all.",
      "scopes",
    );
  }
  const channel = await provider.myChannel(tokens.accessToken);
  const existing = await getChannel(db);
  if (existing && existing.channelId !== channel.id) {
    await provider.revoke(tokens.refreshToken).catch(() => undefined);
    throw new YouTubeError(
      `Another channel (“${existing.title}”) is connected. Disconnect it before connecting “${channel.title}”.`,
      "other_channel",
    );
  }
  const data = {
    title: channel.title,
    accessTokenEnc: seal(env.AUTH_SECRET, "youtube-token", tokens.accessToken),
    refreshTokenEnc: seal(env.AUTH_SECRET, "youtube-token", tokens.refreshToken),
    tokenExpiresAt: tokens.expiresAt,
    scopes: tokens.scopes,
    // Verified: YouTube itself named this channel for these credentials.
    verifiedAt: new Date(now),
    connectedById: actor.id,
  };
  const row = await db.youTubeChannel.upsert({
    where: { channelId: channel.id },
    create: { channelId: channel.id, ...data },
    update: data,
  });
  await recordAudit({
    action: "youtube.channel_connected",
    actor,
    target: { type: "youtube_channel", id: row.id },
    metadata: { channelId: channel.id, title: channel.title, scopes: tokens.scopes },
  });
  return { id: row.id, channelId: channel.id, title: channel.title };
}

/**
 * Disconnect: revoke the access at Google and forget the tokens. The channel row stays, because
 * uploaded videos refer to it.
 */
export async function disconnectChannel(
  db: PrismaClient,
  actor: Actor,
  provider: VideoPublishingProvider | null,
  env: ServerEnv = getServerEnv().env,
) {
  if (!hasPermission(actor.role, "integration:manage")) {
    throw new YouTubeError("Only Super Administrators disconnect the YouTube channel.");
  }
  const channel = await getChannel(db);
  if (!channel) throw new YouTubeError("No channel is connected.");
  const busy = await db.youTubeVideo.count({
    where: { channelId: channel.id, uploadStatus: { in: ["PENDING", "UPLOADING"] } },
  });
  if (busy > 0) throw new YouTubeError("An upload is in progress. Wait for it or cancel it first.");
  let revoked = false;
  if (provider && channel.refreshTokenEnc) {
    try {
      await provider.revoke(open(env.AUTH_SECRET, "youtube-token", channel.refreshTokenEnc));
      revoked = true;
    } catch {
      // The tokens are forgotten either way; the audit entry says Google was not told.
    }
  }
  await db.youTubeChannel.update({
    where: { id: channel.id },
    data: { accessTokenEnc: null, refreshTokenEnc: null, tokenExpiresAt: null, verifiedAt: null },
  });
  await recordAudit({
    action: "youtube.channel_disconnected",
    actor,
    target: { type: "youtube_channel", id: channel.id },
    metadata: { channelId: channel.channelId, revokedAtGoogle: revoked },
  });
  return { revoked };
}

/** A valid access token for the channel, refreshed (and stored sealed) when it has expired. */
export async function accessTokenFor(
  db: PrismaClient,
  provider: VideoPublishingProvider,
  channel: YouTubeChannel,
  env: ServerEnv = getServerEnv().env,
  now = Date.now(),
): Promise<string> {
  if (!channel.refreshTokenEnc) {
    throw new YouTubeAuthError("The YouTube channel is not connected.");
  }
  if (channel.accessTokenEnc && channel.tokenExpiresAt && channel.tokenExpiresAt.getTime() > now) {
    return open(env.AUTH_SECRET, "youtube-token", channel.accessTokenEnc);
  }
  let tokens;
  try {
    tokens = await provider.refresh(
      open(env.AUTH_SECRET, "youtube-token", channel.refreshTokenEnc),
    );
  } catch (error) {
    if (error instanceof YouTubeAuthError) {
      // Google withdrew the authorisation: say so in the Studio until someone reconnects.
      await db.youTubeChannel.update({ where: { id: channel.id }, data: { verifiedAt: null } });
    }
    throw error;
  }
  await db.youTubeChannel.update({
    where: { id: channel.id },
    data: {
      accessTokenEnc: seal(env.AUTH_SECRET, "youtube-token", tokens.accessToken),
      tokenExpiresAt: tokens.expiresAt,
      // Google may rotate the refresh token.
      ...(tokens.refreshToken
        ? { refreshTokenEnc: seal(env.AUTH_SECRET, "youtube-token", tokens.refreshToken) }
        : {}),
    },
  });
  return tokens.accessToken;
}
