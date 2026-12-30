import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A local stand-in for Google OAuth and the YouTube Data API, for tests only. It follows the
 * documented protocol closely enough to exercise the real client over real HTTP: the OAuth code
 * and refresh grants, the resumable upload protocol (Location, Content-Range, 308 + Range),
 * videos.list/update (including the publishAt rules), thumbnails.set, captions.insert and
 * playlistItems.insert.
 *
 * It is NOT YouTube. Nothing here proves that a real upload works; that needs the owner's own
 * OAuth client and channel. The app only talks to it when YOUTUBE_TEST_ORIGIN is set, which
 * accepts loopback addresses only, and the Studio then shows a "test server" banner.
 */

export const FAKE_CHANNEL = { id: "UCtest0000000000000000001", title: "HISTORYVERSE test channel" };
export const FAKE_CLIENT = { id: "test-client-id.apps.invalid", secret: "test-client-secret" };

interface FakeVideo {
  id: string;
  snippet: Record<string, unknown> & { channelId: string };
  status: Record<string, unknown> & { privacyStatus: string; uploadStatus: string };
  processingStatus: string;
  sha256: string;
  bytes: number;
  thumbnail: Buffer | null;
  captions: { language: string; name: string; body: string }[];
  /** How many more reads report "processing" before "succeeded". */
  processingReads: number;
}

interface Session {
  metadata: { snippet: Record<string, unknown>; status: Record<string, unknown> };
  size: number;
  chunks: Buffer[];
  received: number;
  videoId: string | null;
}

export interface FakeYouTube {
  origin: string;
  videos: Map<string, FakeVideo>;
  playlists: Map<string, string[]>;
  requests: { method: string; path: string; authorized: boolean }[];
  /** Fail the next matching requests, e.g. { match: /upload_id/, status: 503, times: 1 }. */
  failNext(rule: {
    match: RegExp;
    method?: string;
    status: number;
    reason?: string;
    times?: number;
    /** Let this many matching requests through first. */
    skip?: number;
  }): void;
  knobs: {
    /** Scopes the "user" grants on the consent screen (default: everything asked for). */
    grantScopes: string[] | null;
    denyConsent: boolean;
    issueRefreshToken: boolean;
    /** Reads that report "processing" after an upload. */
    processingReads: number;
    /** Simulate YouTube ignoring the requested privacy on insert. */
    insertPrivacy: string | null;
    /** Simulate a channel that cannot set custom thumbnails. */
    thumbnailsForbidden: boolean;
  };
  /** Withdraw every authorisation, as when the user removes the app in their Google account. */
  revokeAll(): void;
  /** Expire every access token, as an hour passing would. */
  expireAccessTokens(): void;
  /** Release scheduled videos whose time has come, as YouTube does by itself. */
  releaseDue(now: Date): number;
  uploadedBytes(): number;
  close(): Promise<void>;
}

const json = (
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=UTF-8", ...headers });
  res.end(text);
};
const apiError = (res: ServerResponse, status: number, reason: string, message: string) =>
  json(res, status, { error: { code: status, message, errors: [{ reason, message }] } });

function read(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}

export async function startFakeYouTube(port = 0): Promise<FakeYouTube> {
  const codes = new Map<string, string[]>();
  const refreshTokens = new Map<string, string[]>();
  const accessTokens = new Map<string, string[]>();
  const sessions = new Map<string, Session>();
  const videos = new Map<string, FakeVideo>();
  const playlists = new Map<string, string[]>();
  const requests: FakeYouTube["requests"] = [];
  const failures: {
    match: RegExp;
    method?: string;
    status: number;
    reason: string;
    times: number;
    skip: number;
  }[] = [];
  const knobs: FakeYouTube["knobs"] = {
    grantScopes: null,
    denyConsent: false,
    issueRefreshToken: true,
    processingReads: 0,
    insertPrivacy: null,
    thumbnailsForbidden: false,
  };
  let origin = "";
  const token = (prefix: string) => `${prefix}-${randomBytes(12).toString("hex")}`;

  const resource = (v: FakeVideo, parts: string[]) => ({
    kind: "youtube#video",
    id: v.id,
    ...(parts.includes("snippet") ? { snippet: v.snippet } : {}),
    ...(parts.includes("status") ? { status: v.status } : {}),
    ...(parts.includes("processingDetails")
      ? { processingDetails: { processingStatus: v.processingStatus } }
      : {}),
  });

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", origin);
    const path = url.pathname;
    const method = req.method ?? "GET";
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const scopes = bearer ? accessTokens.get(bearer) : undefined;
    requests.push({ method, path: `${path}${url.search}`, authorized: Boolean(scopes) });
    const body = method === "GET" ? Buffer.alloc(0) : await read(req);

    const matching = failures.find(
      (f) =>
        f.times > 0 && f.match.test(`${path}${url.search}`) && (!f.method || f.method === method),
    );
    const failure = matching && matching.skip > 0 ? ((matching.skip -= 1), undefined) : matching;
    if (failure) {
      failure.times -= 1;
      return apiError(res, failure.status, failure.reason, `Simulated ${failure.status}`);
    }

    // ---- OAuth ---------------------------------------------------------------------------
    if (path === "/o/oauth2/v2/auth" && method === "GET") {
      // Stands in for the consent screen: the "user" answers at once.
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (knobs.denyConsent) back.searchParams.set("error", "access_denied");
      else {
        const asked = (url.searchParams.get("scope") ?? "").split(" ").filter(Boolean);
        const code = token("code");
        codes.set(code, knobs.grantScopes ?? asked);
        back.searchParams.set("code", code);
      }
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }
    if (path === "/token" && method === "POST") {
      const form = new URLSearchParams(body.toString());
      if (
        form.get("client_id") !== FAKE_CLIENT.id ||
        form.get("client_secret") !== FAKE_CLIENT.secret
      ) {
        return json(res, 401, { error: "invalid_client", error_description: "Unknown client." });
      }
      let granted: string[] | undefined;
      let refresh: string | undefined;
      if (form.get("grant_type") === "authorization_code") {
        granted = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        if (granted && knobs.issueRefreshToken) {
          refresh = token("refresh");
          refreshTokens.set(refresh, granted);
        }
      } else if (form.get("grant_type") === "refresh_token") {
        granted = refreshTokens.get(form.get("refresh_token") ?? "");
      }
      if (!granted) {
        return json(res, 400, { error: "invalid_grant", error_description: "Bad Request" });
      }
      const access = token("access");
      accessTokens.set(access, granted);
      return json(res, 200, {
        access_token: access,
        expires_in: 3599,
        scope: granted.join(" "),
        token_type: "Bearer",
        ...(refresh ? { refresh_token: refresh } : {}),
      });
    }
    if (path === "/revoke" && method === "POST") {
      const t = new URLSearchParams(body.toString()).get("token") ?? "";
      if (!refreshTokens.delete(t) && !accessTokens.delete(t)) {
        return json(res, 400, { error: "invalid_token" });
      }
      accessTokens.clear();
      return json(res, 200, {});
    }

    // Test control, for end-to-end tests that run in another process than this server.
    if (path === "/__test/knobs" && method === "POST") {
      Object.assign(knobs, JSON.parse(body.toString()) as Partial<FakeYouTube["knobs"]>);
      return json(res, 200, knobs);
    }
    if (path === "/__test/state" && method === "GET") {
      return json(res, 200, {
        videos: [...videos.values()].map((v) => ({
          id: v.id,
          snippet: v.snippet,
          status: v.status,
          bytes: v.bytes,
          captions: v.captions.length,
          hasThumbnail: Boolean(v.thumbnail),
        })),
      });
    }

    // ---- everything below needs a valid access token --------------------------------------
    if (!scopes) return apiError(res, 401, "authError", "Invalid Credentials");
    const can = (...any: string[]) =>
      any.some((s) => scopes.includes(`https://www.googleapis.com/auth/${s}`));

    if (path === "/youtube/v3/channels" && method === "GET") {
      return json(res, 200, {
        items: [{ id: FAKE_CHANNEL.id, snippet: { title: FAKE_CHANNEL.title } }],
      });
    }

    if (path === "/upload/youtube/v3/videos" && method === "POST") {
      if (!can("youtube.upload", "youtube"))
        return apiError(res, 403, "insufficientPermissions", "Insufficient Permission");
      if (url.searchParams.get("uploadType") !== "resumable")
        return apiError(res, 400, "badRequest", "resumable only");
      const size = Number(req.headers["x-upload-content-length"]);
      const metadata = JSON.parse(body.toString()) as Session["metadata"];
      if (!Number.isFinite(size) || size <= 0 || !metadata.snippet?.title) {
        return apiError(res, 400, "invalidTitle", "Missing title or length");
      }
      if (
        /[<>]/.test(String(metadata.snippet.title)) ||
        /[<>]/.test(String(metadata.snippet.description ?? ""))
      ) {
        return apiError(
          res,
          400,
          "invalidDescription",
          "The request metadata specifies an invalid video description.",
        );
      }
      const id = token("upload");
      sessions.set(id, { metadata, size, chunks: [], received: 0, videoId: null });
      res.writeHead(200, {
        Location: `${origin}/upload/youtube/v3/videos?uploadType=resumable&upload_id=${id}&part=snippet,status`,
        "Content-Length": "0",
      });
      return res.end();
    }
    if (path === "/upload/youtube/v3/videos" && method === "PUT") {
      const session = sessions.get(url.searchParams.get("upload_id") ?? "");
      if (!session) return apiError(res, 404, "notFound", "Upload session not found");
      const finished = () =>
        json(res, 201, resource(videos.get(session.videoId!)!, ["snippet", "status"]));
      const incomplete = () => {
        res.writeHead(308, {
          "Content-Length": "0",
          ...(session.received > 0 ? { Range: `bytes=0-${session.received - 1}` } : {}),
        });
        res.end();
      };
      const range = /^bytes (\*|(\d+)-(\d+))\/(\d+)$/.exec(
        String(req.headers["content-range"] ?? ""),
      );
      if (session.videoId) return finished();
      if (range?.[1] === "*") return incomplete();
      const first = range ? Number(range[2]) : 0;
      // A block that does not continue exactly where the last one ended is not stored.
      if (first !== session.received) return incomplete();
      session.chunks.push(body);
      session.received += body.byteLength;
      if (session.received < session.size) return incomplete();
      const file = Buffer.concat(session.chunks);
      const id = `test${randomBytes(4).toString("hex")}`.slice(0, 11);
      const s = session.metadata.status ?? {};
      videos.set(id, {
        id,
        snippet: { ...session.metadata.snippet, channelId: FAKE_CHANNEL.id },
        status: {
          ...s,
          // YouTube's documented default when privacyStatus is not given.
          privacyStatus: knobs.insertPrivacy ?? String(s.privacyStatus ?? "public"),
          uploadStatus: "uploaded",
        },
        processingStatus: "processing",
        sha256: createHash("sha256").update(file).digest("hex"),
        bytes: file.byteLength,
        thumbnail: null,
        captions: [],
        processingReads: knobs.processingReads,
      });
      session.videoId = id;
      session.chunks = [];
      return finished();
    }

    if (path === "/youtube/v3/videos" && method === "GET") {
      const v = videos.get(url.searchParams.get("id") ?? "");
      if (v) {
        if (v.processingReads > 0) v.processingReads -= 1;
        else if (v.processingStatus === "processing") {
          v.processingStatus = "succeeded";
          v.status.uploadStatus = "processed";
        }
      }
      const parts = (url.searchParams.get("part") ?? "").split(",");
      return json(res, 200, { items: v ? [resource(v, parts)] : [] });
    }
    if (path === "/youtube/v3/videos" && method === "PUT") {
      if (!can("youtube.force-ssl", "youtube"))
        return apiError(res, 403, "insufficientPermissions", "Insufficient Permission");
      const update = JSON.parse(body.toString()) as { id: string; status: Record<string, unknown> };
      const v = videos.get(update.id);
      if (!v) return apiError(res, 404, "videoNotFound", "The video cannot be found.");
      const next = { ...update.status };
      if (next.publishAt) {
        if (next.privacyStatus !== "private") {
          return apiError(res, 400, "invalidPublishAt", "publishAt needs privacyStatus private.");
        }
        // A time in the past publishes at once.
        if (new Date(String(next.publishAt)).getTime() <= Date.now()) {
          next.privacyStatus = "public";
          delete next.publishAt;
        }
      }
      // The status part is replaced: properties left out lose their values.
      v.status = { ...next, uploadStatus: v.status.uploadStatus } as FakeVideo["status"];
      return json(res, 200, resource(v, ["status"]));
    }

    if (path === "/upload/youtube/v3/thumbnails/set" && method === "POST") {
      const v = videos.get(url.searchParams.get("videoId") ?? "");
      if (!v) return apiError(res, 404, "videoNotFound", "The video cannot be found.");
      if (knobs.thumbnailsForbidden) {
        return apiError(
          res,
          403,
          "forbidden",
          "The authenticated user doesn't have permissions to upload and set custom video thumbnails.",
        );
      }
      if (body.subarray(0, 2).toString("hex") !== "ffd8")
        return apiError(res, 400, "invalidImage", "Not a JPEG");
      v.thumbnail = body;
      return json(res, 200, { items: [{ default: { url: `${origin}/vi/${v.id}/default.jpg` } }] });
    }

    if (path === "/upload/youtube/v3/captions" && method === "POST") {
      if (!can("youtube.force-ssl"))
        return apiError(res, 403, "forbidden", "Captions need youtube.force-ssl");
      const text = body.toString();
      const meta = JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(text)?.[1] ?? "{}") as {
        snippet?: { videoId?: string; language?: string; name?: string };
      };
      const v = videos.get(meta.snippet?.videoId ?? "");
      if (!v) return apiError(res, 404, "videoNotFound", "The video cannot be found.");
      const track =
        /application\/octet-stream\r\n\r\n([\s\S]*)\r\n--[^\r\n]+--\r\n$/.exec(text)?.[1] ?? "";
      if (!track) return apiError(res, 400, "contentRequired", "No caption track contents.");
      const language = meta.snippet?.language ?? "";
      const name = meta.snippet?.name ?? "";
      if (v.captions.some((c) => c.language === language && c.name === name)) {
        return apiError(res, 409, "captionExists", "A track with this language and name exists.");
      }
      v.captions.push({ language, name, body: track });
      return json(res, 200, { id: token("caption"), snippet: meta.snippet });
    }

    if (path === "/youtube/v3/playlistItems" && method === "POST") {
      const item = JSON.parse(body.toString()) as {
        snippet: { playlistId: string; resourceId: { videoId: string } };
      };
      if (!videos.has(item.snippet.resourceId.videoId))
        return apiError(res, 404, "videoNotFound", "Video not found.");
      const list = playlists.get(item.snippet.playlistId) ?? [];
      list.push(item.snippet.resourceId.videoId);
      playlists.set(item.snippet.playlistId, list);
      return json(res, 200, { id: token("item"), snippet: item.snippet });
    }

    return apiError(res, 404, "notFound", `No such test endpoint: ${method} ${path}`);
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) apiError(res, 500, "backendError", String(error));
      else res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    origin,
    videos,
    playlists,
    requests,
    knobs,
    failNext: (rule) => failures.push({ reason: "backendError", times: 1, skip: 0, ...rule }),
    revokeAll() {
      refreshTokens.clear();
      accessTokens.clear();
    },
    expireAccessTokens: () => accessTokens.clear(),
    releaseDue(now) {
      let released = 0;
      for (const v of videos.values()) {
        const at = v.status.publishAt ? new Date(String(v.status.publishAt)) : null;
        if (at && at <= now && v.status.privacyStatus === "private") {
          v.status.privacyStatus = "public";
          delete v.status.publishAt;
          released += 1;
        }
      }
      return released;
    },
    uploadedBytes: () => [...videos.values()].reduce((n, v) => n + v.bytes, 0),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
