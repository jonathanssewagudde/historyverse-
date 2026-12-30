import "server-only";

import type {
  OAuthTokens,
  PublishedVideoState,
  UploadProgress,
  VideoPrivacy,
  VideoPublishingProvider,
  VideoUploadMetadata,
} from "@/server/providers/contracts";

/**
 * YouTube Data API v3 and Google OAuth 2.0, over plain fetch. Behaviour follows Google's
 * documentation (videos.insert, the resumable upload protocol, videos.update, thumbnails.set,
 * captions.insert, playlistItems.insert; checked against the discovery document, revision
 * 20261111). See API_INTEGRATIONS.md.
 */

/** Scopes: uploads, plus force-ssl for captions, privacy changes, thumbnails and playlists. */
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
] as const;

/** Units charged against the daily 10,000-unit allowance (uploads have their own allowance). */
export const QUOTA = {
  list: 1,
  update: 50,
  thumbnail: 50,
  captions: 400,
  playlistItem: 50,
} as const;

/** 32 × 256 KiB. Google requires chunks in multiples of 256 KiB (except the last). */
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;

export class YouTubeApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null,
    /** Worth retrying later (server errors, rate limits). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "YouTubeApiError";
  }
}

/** The refresh token was revoked or expired: the channel must be connected again. */
export class YouTubeAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "YouTubeAuthError";
  }
}

export interface YouTubeEndpoints {
  auth: string;
  token: string;
  revoke: string;
  api: string;
  upload: string;
}

export function youtubeEndpoints(testOrigin?: string): YouTubeEndpoints {
  if (testOrigin) {
    return {
      auth: `${testOrigin}/o/oauth2/v2/auth`,
      token: `${testOrigin}/token`,
      revoke: `${testOrigin}/revoke`,
      api: `${testOrigin}/youtube/v3`,
      upload: `${testOrigin}/upload/youtube/v3`,
    };
  }
  return {
    auth: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    revoke: "https://oauth2.googleapis.com/revoke",
    api: "https://www.googleapis.com/youtube/v3",
    upload: "https://www.googleapis.com/upload/youtube/v3",
  };
}

interface GoogleError {
  error?: { code?: number; message?: string; errors?: { reason?: string }[] } | string;
  error_description?: string;
}

async function apiError(res: Response, what: string): Promise<YouTubeApiError> {
  let body: GoogleError = {};
  try {
    body = (await res.json()) as GoogleError;
  } catch {
    /* not JSON */
  }
  const err = typeof body.error === "object" ? body.error : undefined;
  const reason = err?.errors?.[0]?.reason ?? (typeof body.error === "string" ? body.error : null);
  const detail = err?.message ?? body.error_description ?? res.statusText;
  const quota = reason === "quotaExceeded" || reason === "uploadLimitExceeded";
  return new YouTubeApiError(
    `${what} failed (${res.status}${reason ? ` ${reason}` : ""}): ${detail}`.slice(0, 400),
    res.status,
    reason,
    // Quota resets at midnight Pacific time; retrying within the job's backoff will not help.
    !quota && (res.status >= 500 || res.status === 429),
  );
}

interface RawVideo {
  id: string;
  snippet?: { channelId?: string };
  status?: {
    privacyStatus?: VideoPrivacy;
    publishAt?: string;
    uploadStatus?: string;
    failureReason?: string;
    rejectionReason?: string;
    containsSyntheticMedia?: boolean;
    embeddable?: boolean;
    license?: string;
    publicStatsViewable?: boolean;
    selfDeclaredMadeForKids?: boolean;
  };
  processingDetails?: { processingStatus?: string };
}

function toState(v: RawVideo): PublishedVideoState {
  if (!v.status?.privacyStatus) throw new Error("YouTube returned a video without a status.");
  return {
    id: v.id,
    channelId: v.snippet?.channelId ?? "",
    privacyStatus: v.status.privacyStatus,
    publishAt: v.status.publishAt ?? null,
    uploadStatus: v.status.uploadStatus ?? "unknown",
    processingStatus: v.processingDetails?.processingStatus ?? null,
    containsSyntheticMedia: v.status.containsSyntheticMedia ?? null,
    failureReason: v.status.failureReason ?? null,
    rejectionReason: v.status.rejectionReason ?? null,
  };
}

function toTokens(
  body: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  },
  now: number,
): OAuthTokens {
  if (!body.access_token || !body.expires_in) throw new Error("Google returned no access token.");
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    // Refresh a minute early so a token never expires mid-request.
    expiresAt: new Date(now + (body.expires_in - 60) * 1000),
    scopes: (body.scope ?? "").split(" ").filter(Boolean),
  };
}

export function createYouTubeClient(options: {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  endpoints: YouTubeEndpoints;
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): VideoPublishingProvider {
  const http = options.fetch ?? fetch;
  const ep = options.endpoints;
  const now = options.now ?? Date.now;
  const timeout = (ms = options.timeoutMs ?? 60_000) => AbortSignal.timeout(ms);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const uploadOrigin = new URL(ep.upload).origin;

  /** The session URI carries upload rights: only ever send the token to Google's upload host. */
  const checkSession = (sessionUri: string) => {
    const url = new URL(sessionUri);
    if (url.origin !== uploadOrigin || !url.pathname.endsWith("/videos")) {
      throw new YouTubeApiError("Unexpected upload session address.", 0, null, false);
    }
  };

  const tokenRequest = async (form: Record<string, string>) => {
    const res = await http(ep.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: options.clientId,
        client_secret: options.clientSecret,
        ...form,
      }),
      signal: timeout(),
    });
    if (!res.ok) {
      const error = await apiError(res, "Google sign-in");
      if (error.reason === "invalid_grant") {
        throw new YouTubeAuthError(
          "Google no longer accepts the saved authorisation (revoked or expired). Connect the channel again.",
        );
      }
      throw error;
    }
    return toTokens(await res.json(), now());
  };

  const progressFrom = async (res: Response, what: string): Promise<UploadProgress> => {
    if (res.status === 308) {
      const range = /(\d+)-(\d+)/.exec(res.headers.get("range") ?? "");
      return { done: false, uploadedBytes: range ? Number(range[2]) + 1 : 0 };
    }
    if (res.status === 200 || res.status === 201) {
      const video = (await res.json()) as RawVideo;
      if (!video.id || !video.status?.privacyStatus) {
        throw new YouTubeApiError(
          `${what}: YouTube's reply had no video id.`,
          res.status,
          null,
          false,
        );
      }
      return { done: true, video: { id: video.id, privacyStatus: video.status.privacyStatus } };
    }
    throw await apiError(res, what);
  };

  const getRaw = async (accessToken: string, videoId: string): Promise<RawVideo | null> => {
    const url = `${ep.api}/videos?part=snippet,status,processingDetails&id=${encodeURIComponent(videoId)}`;
    const res = await http(url, { headers: bearer(accessToken), signal: timeout() });
    if (!res.ok) throw await apiError(res, "Reading the video");
    const body = (await res.json()) as { items?: RawVideo[] };
    return body.items?.[0] ?? null;
  };

  return {
    id: "youtube",
    scopes: YOUTUBE_SCOPES,

    authorizationUrl(state) {
      const url = new URL(ep.auth);
      url.search = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: options.redirectUri,
        response_type: "code",
        scope: YOUTUBE_SCOPES.join(" "),
        // A refresh token lets the worker upload without the administrator present.
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
      }).toString();
      return url.toString();
    },

    exchangeCode: (code) =>
      tokenRequest({
        code,
        redirect_uri: options.redirectUri,
        grant_type: "authorization_code",
      }),

    refresh: (refreshToken) =>
      tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" }),

    async revoke(token) {
      const res = await http(ep.revoke, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        signal: timeout(),
      });
      // 400 means the token was already invalid: nothing left to revoke.
      if (!res.ok && res.status !== 400) throw await apiError(res, "Revoking access");
    },

    async myChannel(accessToken) {
      const res = await http(`${ep.api}/channels?part=snippet&mine=true`, {
        headers: bearer(accessToken),
        signal: timeout(),
      });
      if (!res.ok) throw await apiError(res, "Reading the channel");
      const body = (await res.json()) as {
        items?: { id: string; snippet?: { title?: string } }[];
      };
      const channel = body.items?.[0];
      if (!channel) {
        throw new YouTubeApiError("This Google account has no YouTube channel.", 200, null, false);
      }
      return { id: channel.id, title: channel.snippet?.title ?? channel.id };
    },

    async startUpload(accessToken, metadata: VideoUploadMetadata, size, mimeType) {
      if (metadata.privacyStatus !== "private") throw new Error("Uploads must start private.");
      const res = await http(`${ep.upload}/videos?uploadType=resumable&part=snippet,status`, {
        method: "POST",
        headers: {
          ...bearer(accessToken),
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(size),
          "X-Upload-Content-Type": mimeType,
        },
        body: JSON.stringify({
          snippet: {
            title: metadata.title,
            description: metadata.description,
            tags: metadata.tags,
            categoryId: metadata.categoryId,
            defaultLanguage: metadata.language,
            defaultAudioLanguage: metadata.language,
          },
          status: {
            // Without this, YouTube makes uploads public by default.
            privacyStatus: "private",
            selfDeclaredMadeForKids: false,
            containsSyntheticMedia: metadata.containsSyntheticMedia,
            embeddable: true,
            license: "youtube",
          },
        }),
        signal: timeout(),
      });
      if (!res.ok) throw await apiError(res, "Starting the upload");
      const sessionUri = res.headers.get("location");
      if (!sessionUri) {
        throw new YouTubeApiError(
          "YouTube did not return an upload session.",
          res.status,
          null,
          true,
        );
      }
      checkSession(sessionUri);
      return { sessionUri };
    },

    async uploadStatus(accessToken, sessionUri, size) {
      checkSession(sessionUri);
      const res = await http(sessionUri, {
        method: "PUT",
        headers: { ...bearer(accessToken), "Content-Range": `bytes */${size}` },
        signal: timeout(),
      });
      if (res.status === 404 || res.status === 410) return null;
      return progressFrom(res, "Checking the upload");
    },

    async uploadChunk(accessToken, sessionUri, chunk, offset, size) {
      checkSession(sessionUri);
      const res = await http(sessionUri, {
        method: "PUT",
        headers: {
          ...bearer(accessToken),
          "Content-Type": "video/mp4",
          "Content-Range": `bytes ${offset}-${offset + chunk.byteLength - 1}/${size}`,
        },
        body: chunk as unknown as BodyInit,
        signal: timeout(10 * 60_000),
      });
      return progressFrom(res, "Uploading");
    },

    async getVideo(accessToken, videoId) {
      const raw = await getRaw(accessToken, videoId);
      return raw ? toState(raw) : null;
    },

    async setPrivacy(accessToken, videoId, change) {
      const current = await getRaw(accessToken, videoId);
      if (!current?.status) {
        throw new YouTubeApiError(
          "The video is no longer on YouTube.",
          404,
          "videoNotFound",
          false,
        );
      }
      // videos.update replaces the whole status part: send every settable field, changing only
      // privacy and the scheduled time.
      const s = current.status;
      const status: Record<string, unknown> = {
        privacyStatus: change.privacyStatus,
        embeddable: s.embeddable ?? true,
        license: s.license ?? "youtube",
        publicStatsViewable: s.publicStatsViewable ?? true,
        selfDeclaredMadeForKids: s.selfDeclaredMadeForKids ?? false,
        containsSyntheticMedia: s.containsSyntheticMedia ?? false,
      };
      if (change.publishAt) {
        if (change.privacyStatus !== "private")
          throw new Error("Only private videos can be scheduled.");
        status.publishAt = change.publishAt;
      }
      const res = await http(`${ep.api}/videos?part=status`, {
        method: "PUT",
        headers: { ...bearer(accessToken), "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ id: videoId, status }),
        signal: timeout(),
      });
      if (!res.ok) throw await apiError(res, "Changing the video's visibility");
      const updated = (await res.json()) as RawVideo;
      return toState({ ...current, ...updated, snippet: current.snippet });
    },

    async setThumbnail(accessToken, videoId, jpeg) {
      const res = await http(
        `${ep.upload}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
        {
          method: "POST",
          headers: { ...bearer(accessToken), "Content-Type": "image/jpeg" },
          body: jpeg as unknown as BodyInit,
          signal: timeout(),
        },
      );
      if (!res.ok) throw await apiError(res, "Setting the thumbnail");
    },

    async insertCaptions(accessToken, videoId, track) {
      const boundary = `historyverse-${now().toString(36)}`;
      const meta = JSON.stringify({
        snippet: { videoId, language: track.language, name: track.name, isDraft: false },
      });
      const enc = new TextEncoder();
      const body = new Uint8Array(
        Buffer.concat([
          enc.encode(
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
          ),
          track.body,
          enc.encode(`\r\n--${boundary}--\r\n`),
        ]),
      );
      const res = await http(`${ep.upload}/captions?part=snippet&uploadType=multipart`, {
        method: "POST",
        headers: {
          ...bearer(accessToken),
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: body as unknown as BodyInit,
        signal: timeout(),
      });
      if (res.status === 409) return "exists";
      if (!res.ok) throw await apiError(res, "Adding captions");
      return "inserted";
    },

    async addToPlaylist(accessToken, playlistId, videoId) {
      const res = await http(`${ep.api}/playlistItems?part=snippet`, {
        method: "POST",
        headers: { ...bearer(accessToken), "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({
          snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } },
        }),
        signal: timeout(),
      });
      if (!res.ok) throw await apiError(res, "Adding to the playlist");
    },
  };
}
