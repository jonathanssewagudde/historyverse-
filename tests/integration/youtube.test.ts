import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/roles";
import type { Manifest } from "@/lib/video/manifest";
import { licenses } from "../../prisma/seed";
import { open } from "@/server/crypto/secret-box";
import { getDb } from "@/server/db/client";
import { parseServerEnv } from "@/server/env";
import { getQueue } from "@/server/jobs/queue";
import { runJob } from "@/server/jobs/runner";
import { cancelJob, retryJob } from "@/server/jobs/service";
import { createLocalStorage } from "@/server/storage/local";
import {
  accessTokenFor,
  beginConnect,
  completeConnect,
  disconnectChannel,
  getChannel,
  getYouTube,
  getYouTubeStatus,
} from "@/server/youtube/channel";
import { YouTubeAuthError } from "@/server/youtube/client";
import {
  abandonUpload,
  createPublishHandler,
  createYouTubeUploadHandler,
  makePrivate,
  prepareUpload,
  publishedVideoForArticle,
  requestPublication,
  syncPendingVideos,
  syncVideo,
  uploadPlan,
} from "@/server/youtube/videos";
import {
  FAKE_CHANNEL,
  FAKE_CLIENT,
  startFakeYouTube,
  type FakeYouTube,
} from "../support/fake-youtube";

/**
 * The YouTube flow end to end, against a local stand-in for Google's servers (see
 * tests/support/fake-youtube.ts): real HTTP, the real client, the real jobs. This proves the
 * logic and the protocol handling. It does not prove a real upload: that needs the owner's own
 * Google OAuth client and channel.
 */

const storage = createLocalStorage(mkdtempSync(path.join(tmpdir(), "hv-youtube-test-")));
const CHUNK = 4 * 256 * 1024;
const mp4 = new Uint8Array(randomBytes(3 * CHUNK + 12_345));
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

let fake: FakeYouTube;
let env: ReturnType<typeof parseServerEnv>["env"];
let db: PrismaClient;
type TestActor = { id: string; email: string; role: Role };
const owner: TestActor = { id: "yt-owner", email: "o@yt.invalid", role: "SUPER_ADMINISTRATOR" };
const admin: TestActor = { id: "yt-admin", email: "a@yt.invalid", role: "ADMINISTRATOR" };
const editor: TestActor = { id: "yt-editor", email: "e@yt.invalid", role: "EDITOR" };
let documentaryId: string;
let articleId: string;
let landscape: string;
let vertical: string;
let reconId: string;

const provider = () => getYouTube(env);
const handlers = () => ({
  YOUTUBE_UPLOAD: createYouTubeUploadHandler(provider, () => storage, {
    env: () => env,
    chunkBytes: CHUNK,
    pollMs: 0,
    polls: 5,
  }),
  PUBLISH: createPublishHandler(provider, { env: () => env }),
});
const jobOf = async (type: "YOUTUBE_UPLOAD" | "PUBLISH", videoRowId: string) =>
  (
    await db.productionJob.findFirstOrThrow({
      where: { type, input: { path: ["youtubeVideoId"], equals: videoRowId } },
      orderBy: { createdAt: "desc" },
    })
  ).id;

async function connect(actor = owner) {
  const started = beginConnect(actor, provider(), env);
  // The stand-in's consent screen answers with a redirect carrying the code.
  const res = await fetch(started.url, { redirect: "manual" });
  const back = new URL(res.headers.get("location")!);
  return completeConnect(
    db,
    actor,
    provider(),
    {
      code: back.searchParams.get("code") ?? "",
      state: back.searchParams.get("state")!,
      cookie: started.cookie,
    },
    env,
  );
}

const manifestFor = (renderId: string, format: string, recon: boolean): Manifest => ({
  documentary: "The Kingdom of Testland",
  script: { version: 1, approvedBy: "YT Editor", approvedAt: null },
  render: { id: renderId, format, width: 1920, height: 1080, seconds: 95 },
  containsAiReconstruction: recon,
  images: [
    {
      title: "King Mwanga II Buganda",
      kind: "Archival photograph",
      source: "Wikimedia Commons",
      sourceUrl: null,
      license: "Public domain",
      attribution: "Public domain, via Wikimedia Commons",
      scenes: [1, 2, 3],
    },
    ...(recon
      ? [
          {
            title: "Test reconstruction",
            kind: "AI reconstruction",
            source: "HISTORYVERSE test",
            sourceUrl: null,
            license: "HISTORYVERSE original",
            attribution: "Test image",
            scenes: [4],
          },
        ]
      : []),
  ],
  narration: [1, 2, 3, 4].map((scene) => ({
    scene,
    source: "SYNTHESIZED",
    provider: "espeak",
    voice: "en-gb",
    voiceLicense: "eSpeak NG synthetic voice",
  })),
  syntheticVoice: true,
  music: null,
  sources: [{ title: "A History of Testland", url: null, scenes: [1, 2, 3, 4] }],
  generatedAt: "2026-11-13T10:00:00.000Z",
});

beforeAll(async () => {
  fake = await startFakeYouTube();
  env = parseServerEnv({
    AUTH_SECRET: "youtube-integration-test-secret-0123456789",
    YOUTUBE_OAUTH_CLIENT_ID: FAKE_CLIENT.id,
    YOUTUBE_OAUTH_CLIENT_SECRET: FAKE_CLIENT.secret,
    YOUTUBE_OAUTH_REDIRECT_URI: "http://127.0.0.1:3100/api/youtube/oauth/callback",
    YOUTUBE_TEST_ORIGIN: fake.origin,
    YOUTUBE_PLAYLIST_ID: "PLtestplaylist0001",
  }).env;
  db = getDb();
  for (const license of licenses) await db.mediaLicense.create({ data: license });
  await db.user.createMany({
    data: [
      { id: owner.id, name: "YT Owner", email: owner.email, role: owner.role },
      { id: admin.id, name: "YT Admin", email: admin.email, role: admin.role },
      { id: editor.id, name: "YT Editor", email: editor.email, role: editor.role },
    ],
  });
  const pd = await db.mediaLicense.findUniqueOrThrow({ where: { code: "PD" } });
  const original = await db.mediaLicense.findUniqueOrThrow({ where: { code: "HV-ORIGINAL" } });
  const jpeg = new Uint8Array(readFileSync("tests/fixtures/media/king-mwanga-ii-buganda.jpg"));
  await storage.put("media/yt/photo.jpg", jpeg, "image/jpeg");
  await storage.put("thumbnails/yt/thumb.jpg", jpeg, "image/jpeg");
  const media = (
    kind: "AUTHENTIC_PHOTO" | "AI_RECONSTRUCTION",
    title: string,
    licenseId: string,
    key: string,
  ) =>
    db.mediaAsset.create({
      data: {
        kind,
        title,
        sourceName: "Test",
        attribution: "Test",
        licenseId,
        storageKey: key,
        mimeType: "image/jpeg",
        reviewStatus: "APPROVED",
      },
    });
  const photo = await media(
    "AUTHENTIC_PHOTO",
    "King Mwanga II Buganda",
    pd.id,
    "media/yt/photo.jpg",
  );
  reconId = (
    await media("AI_RECONSTRUCTION", "Test reconstruction", original.id, "media/yt/recon.jpg")
  ).id;

  const article = await db.article.create({
    data: {
      slug: "testland",
      title: "The Kingdom of Testland",
      summary: "How Testland rose on the shore of a great lake.",
      template: "KINGDOM",
      status: "EDITORIAL_APPROVAL",
      tags: { create: [{ slug: "great-lakes", name: "Great Lakes" }] },
    },
  });
  articleId = article.id;
  const doc = await db.documentary.create({
    data: { slug: "testland-film", title: "The Kingdom of <Testland>", articleId },
  });
  documentaryId = doc.id;
  const script = await db.documentaryScript.create({
    data: {
      documentaryId,
      targetDurationSeconds: 95,
      status: "APPROVED",
      approvedById: editor.id,
      approvedAt: new Date(),
    },
  });
  const scenes = [
    ["hook", 20, photo.id],
    ["background", 30, photo.id],
    ["turning-points", 30, photo.id],
    ["conclusion", 15, reconId],
  ] as const;
  for (const [i, [beat, seconds, mediaId]] of scenes.entries()) {
    const scene = await db.documentaryScene.create({
      data: {
        scriptId: script.id,
        position: i,
        beat,
        narration: `Scene ${i + 1} of Testland.`,
        durationSeconds: new Prisma.Decimal(seconds),
        assets: { create: { mediaId } },
      },
    });
    await db.voiceover.create({
      data: {
        scriptId: script.id,
        sceneId: scene.id,
        storageKey: `voiceovers/yt/${i}.wav`,
        mimeType: "audio/wav",
        durationMs: seconds * 1000 - 500,
        voiceLicense: "eSpeak NG synthetic voice",
        status: "READY",
      },
    });
  }
  const render = async (format: "LANDSCAPE_1080P" | "VERTICAL_1080P", recon: boolean) => {
    const key = `renders/yt/${format.toLowerCase()}.mp4`;
    await storage.put(key, mp4, "video/mp4");
    const r = await db.videoRender.create({
      data: {
        documentaryId,
        scriptId: script.id,
        format,
        width: format === "LANDSCAPE_1080P" ? 1920 : 1080,
        height: format === "LANDSCAPE_1080P" ? 1080 : 1920,
        status: "SUCCEEDED",
        progress: 100,
        storageKey: key,
        bytes: BigInt(mp4.byteLength),
        durationSeconds: new Prisma.Decimal(95),
        finishedAt: new Date(),
      },
    });
    await db.videoRender.update({
      where: { id: r.id },
      data: { manifest: manifestFor(r.id, format, recon) as unknown as Prisma.InputJsonObject },
    });
    const srt = new TextEncoder().encode(
      "1\n00:00:00,000 --> 00:00:02,000\nScene 1 of Testland.\n",
    );
    await storage.put(`captions/yt/${format.toLowerCase()}.srt`, srt, "application/x-subrip");
    await db.videoAsset.create({
      data: {
        documentaryId,
        kind: "SUBTITLES",
        title: `Captions v1 (SRT, en) for render ${r.id}`,
        storageKey: `captions/yt/${format.toLowerCase()}.srt`,
        mimeType: "application/x-subrip",
        language: "en",
      },
    });
    return r.id;
  };
  landscape = await render("LANDSCAPE_1080P", true);
  vertical = await render("VERTICAL_1080P", true);
  await db.thumbnail.create({
    data: {
      documentaryId,
      storageKey: "thumbnails/yt/thumb.jpg",
      headline: "Testland",
      isSelected: true,
    },
  });
});

afterAll(async () => {
  await getQueue()?.close();
  await fake.close();
});

describe("configuration", () => {
  it("is unavailable without an OAuth client, and never points at a remote test server", () => {
    expect(getYouTubeStatus(parseServerEnv({ AUTH_SECRET: "x".repeat(40) }).env)).toEqual({
      ok: false,
      reason:
        "YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, YOUTUBE_OAUTH_REDIRECT_URI not set.",
    });
    const parsed = parseServerEnv({ YOUTUBE_TEST_ORIGIN: "https://evil.example.com" });
    expect(parsed.env.YOUTUBE_TEST_ORIGIN).toBeUndefined();
    expect(parsed.issues.map((i) => i.key)).toContain("YOUTUBE_TEST_ORIGIN");
    expect(getYouTubeStatus(env)).toMatchObject({
      ok: true,
      testServer: fake.origin,
      categoryId: "27",
    });
  });
});

describe("connecting the channel", () => {
  it("only Super Administrators connect, and uploads need a channel", async () => {
    expect(() => beginConnect(admin, provider(), env)).toThrow(/Only Super Administrators/);
    await expect(
      prepareUpload(
        db,
        storage,
        admin,
        { renderId: landscape, title: "t", intro: "", tags: [], disclose: false },
        env,
      ),
    ).rejects.toThrow(/No YouTube channel is connected/);
  });

  it("asks for offline access to exactly the scopes it needs", () => {
    const url = new URL(beginConnect(owner, provider(), env).url);
    expect(url.origin + url.pathname).toBe(`${fake.origin}/o/oauth2/v2/auth`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: FAKE_CLIENT.id,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      scope:
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl",
    });
    expect(url.searchParams.get("state")).toMatch(/^[\w-]{32}$/);
  });

  it("refuses an answer that did not start in this browser or for this person", async () => {
    const started = beginConnect(owner, provider(), env);
    const state = new URL(started.url).searchParams.get("state")!;
    const other = { ...owner, id: "someone-else" };
    for (const [actor, input] of [
      [owner, { code: "c", state: "forged-state", cookie: started.cookie }],
      [owner, { code: "c", state, cookie: undefined }],
      [owner, { code: "c", state, cookie: `${started.cookie}x` }],
      [other, { code: "c", state, cookie: started.cookie }],
    ] as const) {
      await expect(completeConnect(db, actor, provider(), input, env)).rejects.toThrow(
        /did not start in this browser/,
      );
    }
    await expect(
      completeConnect(
        db,
        owner,
        provider(),
        { code: "c", state, cookie: started.cookie },
        env,
        Date.now() + 11 * 60_000,
      ),
    ).rejects.toThrow(/took too long/);
    expect(await getChannel(db)).toBeNull();
  });

  it("refuses partial permissions and missing long-term access", async () => {
    fake.knobs.grantScopes = ["https://www.googleapis.com/auth/youtube.upload"];
    await expect(connect()).rejects.toThrow(/Not every permission was granted/);
    fake.knobs.grantScopes = null;
    fake.knobs.issueRefreshToken = false;
    await expect(connect()).rejects.toThrow(/did not return long-term access/);
    fake.knobs.issueRefreshToken = true;
    expect(await getChannel(db)).toBeNull();
  });

  it("stores the channel YouTube names, with the tokens sealed", async () => {
    const connected = await connect();
    expect(connected).toMatchObject({ channelId: FAKE_CHANNEL.id, title: FAKE_CHANNEL.title });
    const row = (await getChannel(db))!;
    expect(row.verifiedAt).not.toBeNull();
    expect(row.connectedById).toBe(owner.id);
    expect(row.refreshTokenEnc).toMatch(/^v1\./);
    expect(row.refreshTokenEnc).not.toContain("refresh-");
    expect(row.accessTokenEnc).not.toContain("access-");
    expect(open(env.AUTH_SECRET, "youtube-token", row.refreshTokenEnc!)).toMatch(/^refresh-/);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "youtube.channel_connected" },
    });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/refresh-|access-/);
  });

  it("refreshes an expired access token and stores the new one", async () => {
    const before = (await getChannel(db))!;
    const first = await accessTokenFor(db, provider(), before, env);
    expect(await accessTokenFor(db, provider(), before, env)).toBe(first);
    const later = Date.now() + 2 * 3600_000;
    const second = await accessTokenFor(db, provider(), before, env, later);
    expect(second).not.toBe(first);
    const after = (await getChannel(db))!;
    expect(open(env.AUTH_SECRET, "youtube-token", after.accessTokenEnc!)).toBe(second);
  });
});

describe("uploading privately", () => {
  let videoRowId: string;

  it("lists what blocks an upload", async () => {
    await db.mediaAsset.update({ where: { id: reconId }, data: { reviewStatus: "PENDING" } });
    const plan = await uploadPlan(db, landscape);
    expect(plan.problems.join(" ")).toMatch(/Scene 4: “Test reconstruction” cannot be used/);
    await expect(
      prepareUpload(
        db,
        storage,
        admin,
        { renderId: landscape, title: "t", intro: "", tags: [], disclose: false },
        env,
      ),
    ).rejects.toThrow(/Cannot upload yet/);
    await db.mediaAsset.update({ where: { id: reconId }, data: { reviewStatus: "APPROVED" } });
    const ready = await uploadPlan(db, landscape);
    expect(ready.problems).toEqual([]);
    expect(ready.warnings).toEqual([expect.stringMatching(/article is not published/)]);
    expect(ready.chapters).toEqual([
      { start: 0, title: "Introduction" },
      { start: 20, title: "Background" },
      { start: 50, title: "Turning points" },
      { start: 80, title: "Conclusion" },
    ]);
  });

  it("only administrators upload", async () => {
    await expect(
      prepareUpload(
        db,
        storage,
        editor,
        { renderId: landscape, title: "t", intro: "", tags: [], disclose: false },
        env,
      ),
    ).rejects.toThrow(/Only administrators upload/);
  });

  it("prepares the metadata and queues a private upload", async () => {
    const prepared = await prepareUpload(
      db,
      storage,
      admin,
      {
        renderId: landscape,
        title: "The Kingdom of <Testland>",
        intro: "How Testland rose on the shore of a great lake.",
        tags: ["Testland", "history", "testland"],
        disclose: false,
      },
      env,
    );
    videoRowId = prepared.id;
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } });
    expect(row).toMatchObject({
      title: "The Kingdom of ‹Testland›",
      tags: ["Testland", "history"],
      privacy: "PRIVATE",
      uploadStatus: "PENDING",
      videoId: null,
      verifiedAt: null,
    });
    expect(row.description).toContain(
      "00:00 Introduction\n00:20 Background\n00:50 Turning points\n01:20 Conclusion",
    );
    expect(row.description).toContain(
      "This film contains AI-generated historical reconstructions.",
    );
    expect(row.description).toContain(
      "• King Mwanga II Buganda — Archival photograph. Public domain.",
    );
    expect(row.description).toContain("Narration: synthetic voice (espeak, en-gb).");
    expect(row.description).not.toContain("Read the full article");
    // The same render cannot be uploaded twice.
    await expect(
      prepareUpload(
        db,
        storage,
        admin,
        { renderId: landscape, title: "t", intro: "", tags: [], disclose: false },
        env,
      ),
    ).rejects.toThrow(/already uploaded or being uploaded/);
    expect((await db.documentary.findUniqueOrThrow({ where: { id: documentaryId } })).status).toBe(
      "READY_FOR_UPLOAD",
    );
  });

  it("resumes after an interruption instead of starting again", async () => {
    // Four parts; YouTube answers the third with a server error, once.
    fake.failNext({ match: /upload_id=/, method: "PUT", status: 503, skip: 2 });
    const jobId = await jobOf("YOUTUBE_UPLOAD", videoRowId);
    expect(await runJob(db, jobId, handlers())).toBe("retry");
    const mid = await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } });
    expect(mid).toMatchObject({ uploadStatus: "UPLOADING", videoId: null, uploadProgress: 66 });
    // The session address grants upload rights, so it is stored sealed.
    expect(mid.uploadSessionEnc).toMatch(/^v1\./);
    expect(mid.uploadSessionEnc).not.toContain("upload_id");
    expect(fake.videos.size).toBe(0);
    const job = await db.productionJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.error).toMatch(/Attempt 1 failed, will retry: Uploading failed \(503/);
    expect(job.error).not.toContain("upload_id");

    expect(await runJob(db, jobId, handlers())).toBe("succeeded");
    // One session only: the second run asked YouTube how far it got and continued from there.
    const uploads = fake.requests.filter((r) => r.path.startsWith("/upload/youtube/v3/videos"));
    expect(uploads.filter((r) => r.method === "POST")).toHaveLength(1);
    // 2 parts, 1 failure, 1 status question, then the remaining 2 parts.
    expect(uploads.filter((r) => r.method === "PUT")).toHaveLength(6);
    expect(fake.videos.size).toBe(1);
  });

  it("the video on YouTube is private, complete and disclosed; only YouTube's answers are recorded", async () => {
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } });
    const onYouTube = fake.videos.get(row.videoId!)!;
    expect(onYouTube.sha256).toBe(sha(mp4));
    expect(onYouTube.bytes).toBe(mp4.byteLength);
    expect(onYouTube.status).toMatchObject({
      privacyStatus: "private",
      containsSyntheticMedia: true,
      selfDeclaredMadeForKids: false,
    });
    expect(onYouTube.snippet).toMatchObject({
      title: "The Kingdom of ‹Testland›",
      categoryId: "27",
      defaultLanguage: "en",
      tags: ["Testland", "history"],
      channelId: FAKE_CHANNEL.id,
    });
    expect(row).toMatchObject({
      privacy: "PRIVATE",
      uploadStatus: "UPLOADED",
      uploadProgress: 100,
      processingStatus: "succeeded",
      syntheticMediaDisclosed: true,
      captionsUploaded: true,
      thumbnailSet: true,
      playlistId: "PLtestplaylist0001",
      uploadSessionEnc: null,
      error: null,
    });
    expect(row.verifiedAt).not.toBeNull();
    // 1 read + captions 400 + playlist 50 + thumbnail 50 (uploads have their own allowance).
    expect(row.quotaUnits).toBe(501);
    expect(onYouTube.captions).toEqual([
      {
        language: "en",
        name: "",
        body: "1\n00:00:00,000 --> 00:00:02,000\nScene 1 of Testland.\n",
      },
    ]);
    expect(onYouTube.thumbnail?.byteLength).toBeGreaterThan(1000);
    expect(fake.playlists.get("PLtestplaylist0001")).toEqual([row.videoId]);
    expect((await db.documentary.findUniqueOrThrow({ where: { id: documentaryId } })).status).toBe(
      "PRIVATE_UPLOADED",
    );
    // Every API call carried a valid token, and none of them is in the audit log.
    expect(
      fake.requests
        .filter((r) => r.path.startsWith("/youtube") || r.path.startsWith("/upload"))
        .every((r) => r.authorized),
    ).toBe(true);
    const audits = await db.auditLog.findMany({ where: { action: { startsWith: "youtube." } } });
    expect(JSON.stringify(audits)).not.toMatch(/access-[0-9a-f]{8}|refresh-[0-9a-f]{8}|upload_id/);
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(["youtube.upload_approved", "youtube.uploaded"]),
    );
  });

  it("waits for a Short to finish processing before setting its thumbnail", async () => {
    fake.knobs.processingReads = 100;
    const { id } = await prepareUpload(
      db,
      storage,
      admin,
      { renderId: vertical, title: "Testland in a minute", intro: "", tags: [], disclose: false },
      env,
    );
    expect(await runJob(db, await jobOf("YOUTUBE_UPLOAD", id), handlers())).toBe("succeeded");
    let row = await db.youTubeVideo.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      uploadStatus: "PROCESSING",
      thumbnailSet: false,
      captionsUploaded: true,
    });
    // Later, the scheduled check finds it processed and finishes the job.
    fake.videos.get(row.videoId!)!.processingReads = 0;
    expect(await syncPendingVideos(db, provider(), storage, { env })).toEqual({
      checked: 1,
      failed: [],
    });
    row = await db.youTubeVideo.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ uploadStatus: "UPLOADED", thumbnailSet: true });
    fake.knobs.processingReads = 0;
  });

  it("keeps the upload when an extra fails, and says which one", async () => {
    const row = await db.youTubeVideo.findFirstOrThrow({ where: { renderId: vertical } });
    await db.youTubeVideo.update({ where: { id: row.id }, data: { thumbnailSet: false } });
    fake.knobs.thumbnailsForbidden = true;
    const { notes } = await syncVideo(db, provider(), storage, row.id, { env });
    expect(notes).toEqual([
      expect.stringMatching(/^Thumbnail: Setting the thumbnail failed \(403 forbidden\)/),
    ]);
    const after = await db.youTubeVideo.findUniqueOrThrow({ where: { id: row.id } });
    expect(after).toMatchObject({ uploadStatus: "UPLOADED", thumbnailSet: false });
    expect(after.error).toMatch(/Thumbnail:/);
    fake.knobs.thumbnailsForbidden = false;
    await syncVideo(db, provider(), storage, row.id, { env });
    expect((await db.youTubeVideo.findUniqueOrThrow({ where: { id: row.id } })).error).toBeNull();
  });

  it("puts a video back to private if YouTube ever reports otherwise after an upload", async () => {
    const third = await db.videoRender.create({
      data: {
        documentaryId,
        scriptId: (await db.videoRender.findUniqueOrThrow({ where: { id: landscape } })).scriptId,
        format: "LANDSCAPE_1080P",
        width: 1920,
        height: 1080,
        status: "SUCCEEDED",
        storageKey: "renders/yt/landscape_1080p.mp4",
        durationSeconds: new Prisma.Decimal(95),
      },
    });
    await db.videoRender.update({
      where: { id: third.id },
      data: {
        manifest: manifestFor(
          third.id,
          "LANDSCAPE_1080P",
          true,
        ) as unknown as Prisma.InputJsonObject,
      },
    });
    fake.knobs.insertPrivacy = "public";
    const { id } = await prepareUpload(
      db,
      storage,
      admin,
      { renderId: third.id, title: "Second cut", intro: "", tags: [], disclose: false },
      env,
    );
    expect(await runJob(db, await jobOf("YOUTUBE_UPLOAD", id), handlers())).toBe("succeeded");
    fake.knobs.insertPrivacy = null;
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id } });
    expect(fake.videos.get(row.videoId!)!.status.privacyStatus).toBe("private");
    expect(row.privacy).toBe("PRIVATE");
    expect(
      await db.auditLog.count({
        where: { action: "youtube.unexpected_privacy_corrected", targetId: id },
      }),
    ).toBe(1);
  });

  it("fails for good, without retrying, when the daily upload allowance is used up", async () => {
    const fourth = await db.videoRender.create({
      data: {
        documentaryId,
        scriptId: (await db.videoRender.findUniqueOrThrow({ where: { id: landscape } })).scriptId,
        format: "VERTICAL_1080P",
        width: 1080,
        height: 1920,
        status: "SUCCEEDED",
        storageKey: "renders/yt/vertical_1080p.mp4",
        durationSeconds: new Prisma.Decimal(95),
      },
    });
    await db.videoRender.update({
      where: { id: fourth.id },
      data: {
        manifest: manifestFor(
          fourth.id,
          "VERTICAL_1080P",
          false,
        ) as unknown as Prisma.InputJsonObject,
      },
    });
    const { id } = await prepareUpload(
      db,
      storage,
      admin,
      { renderId: fourth.id, title: "Third cut", intro: "", tags: [], disclose: false },
      env,
    );
    fake.failNext({
      match: /uploadType=resumable/,
      method: "POST",
      status: 403,
      reason: "uploadLimitExceeded",
    });
    expect(await runJob(db, await jobOf("YOUTUBE_UPLOAD", id), handlers())).toBe("failed");
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ uploadStatus: "FAILED", videoId: null });
    expect(row.error).toMatch(/Starting the upload failed \(403 uploadLimitExceeded\)/);
    // A failed upload frees the render for another try; an abandoned one too.
    const again = await prepareUpload(
      db,
      storage,
      admin,
      { renderId: fourth.id, title: "Third cut", intro: "", tags: [], disclose: true },
      env,
    );
    await abandonUpload(db, admin, again.id);
    expect(await runJob(db, await jobOf("YOUTUBE_UPLOAD", again.id), handlers())).toBe("skipped");
    expect(
      (await db.youTubeVideo.findUniqueOrThrow({ where: { id: again.id } })).uploadStatus,
    ).toBe("FAILED");
  });
});

describe("publishing", () => {
  let videoRowId: string;
  let videoId: string;
  const publish = (input: Partial<Parameters<typeof requestPublication>[3]> = {}, actor = admin) =>
    requestPublication(db, actor, videoRowId, {
      privacy: "PUBLIC",
      when: null,
      confirmed: true,
      ...input,
    });

  beforeAll(async () => {
    const row = await db.youTubeVideo.findFirstOrThrow({ where: { renderId: landscape } });
    videoRowId = row.id;
    videoId = row.videoId!;
  });

  it("needs an administrator, a confirmation and a published article", async () => {
    await expect(publish({}, editor)).rejects.toThrow(/Only administrators publish/);
    await expect(publish({ confirmed: false })).rejects.toThrow(/Confirm that you watched/);
    await expect(publish()).rejects.toThrow(
      /article “The Kingdom of Testland” must be published first/,
    );
    expect(await db.publicationSchedule.count()).toBe(0);
    expect(await publishedVideoForArticle(db, articleId)).toBeNull();
    await db.article.update({
      where: { id: articleId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
  });

  it("refuses when YouTube does not show the AI disclosure", async () => {
    fake.videos.get(videoId)!.status.containsSyntheticMedia = false;
    await syncVideo(db, provider(), storage, videoRowId, { env });
    await expect(publish()).rejects.toThrow(/does not show the altered-content disclosure/);
    fake.videos.get(videoId)!.status.containsSyntheticMedia = true;
    await syncVideo(db, provider(), storage, videoRowId, { env });
  });

  it("validates schedules", async () => {
    const soon = new Date(Date.now() + 60_000);
    await expect(publish({ when: soon })).rejects.toThrow(/at least 15 minutes ahead/);
    const later = new Date(Date.now() + 3600_000);
    await expect(publish({ when: later, privacy: "UNLISTED" })).rejects.toThrow(
      /Only public releases can be scheduled/,
    );
  });

  it("schedules a release on YouTube itself, and records it when YouTube releases the video", async () => {
    const when = new Date(Date.now() + 2 * 3600_000);
    const { scheduleId } = await publish({ when });
    await expect(publish()).rejects.toThrow(/A publication is already approved/);
    expect(await runJob(db, await jobOf("PUBLISH", videoRowId), handlers())).toBe("succeeded");
    expect(fake.videos.get(videoId)!.status).toMatchObject({
      privacyStatus: "private",
      publishAt: when.toISOString(),
      containsSyntheticMedia: true,
    });
    let row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } });
    expect(row.privacy).toBe("PRIVATE");
    expect(row.publishAt?.toISOString()).toBe(when.toISOString());
    expect((await db.documentary.findUniqueOrThrow({ where: { id: documentaryId } })).status).toBe(
      "SCHEDULED",
    );
    expect(
      (await db.publicationSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).status,
    ).toBe("APPROVED");
    expect(await publishedVideoForArticle(db, articleId)).toBeNull();

    // The time comes: YouTube releases it, and the next check records that.
    const after = new Date(when.getTime() + 60_000);
    expect(fake.releaseDue(after)).toBe(1);
    expect(await syncPendingVideos(db, provider(), storage, { env, now: after })).toMatchObject({
      failed: [],
    });
    row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } });
    expect(row).toMatchObject({ privacy: "PUBLIC", publishAt: null });
    expect(row.publishedAt).not.toBeNull();
    expect(
      (await db.publicationSchedule.findUniqueOrThrow({ where: { id: scheduleId } })).status,
    ).toBe("PUBLISHED");
    const doc = await db.documentary.findUniqueOrThrow({ where: { id: documentaryId } });
    expect(doc.status).toBe("PUBLISHED");
    expect(await publishedVideoForArticle(db, articleId)).toMatchObject({
      videoId,
      title: "The Kingdom of ‹Testland›",
    });
  });

  it("takes a video down at once", async () => {
    await expect(makePrivate(db, provider(), editor, videoRowId, env)).rejects.toThrow(
      /Only administrators/,
    );
    await makePrivate(db, provider(), admin, videoRowId, env);
    expect(fake.videos.get(videoId)!.status.privacyStatus).toBe("private");
    expect((await db.youTubeVideo.findUniqueOrThrow({ where: { id: videoRowId } })).privacy).toBe(
      "PRIVATE",
    );
    expect((await db.documentary.findUniqueOrThrow({ where: { id: documentaryId } })).status).toBe(
      "PRIVATE_UPLOADED",
    );
    expect(await publishedVideoForArticle(db, articleId)).toBeNull();
  });

  it("publishes now, as the approver, and withdraws the approval if they lost the right", async () => {
    // A video that was public before cannot be scheduled again.
    await expect(publish({ when: new Date(Date.now() + 3600_000) })).rejects.toThrow(
      /cannot schedule a video that was published before/,
    );
    const first = await publish({ privacy: "UNLISTED" });
    await db.user.update({ where: { id: admin.id }, data: { role: "EDITOR" } });
    expect(await runJob(db, await jobOf("PUBLISH", videoRowId), handlers())).toBe("failed");
    expect(
      (await db.publicationSchedule.findUniqueOrThrow({ where: { id: first.scheduleId } })).status,
    ).toBe("FAILED");
    expect(fake.videos.get(videoId)!.status.privacyStatus).toBe("private");
    await db.user.update({ where: { id: admin.id }, data: { role: "ADMINISTRATOR" } });

    const second = await publish();
    expect(await runJob(db, await jobOf("PUBLISH", videoRowId), handlers())).toBe("succeeded");
    expect(fake.videos.get(videoId)!.status.privacyStatus).toBe("public");
    expect(
      (await db.publicationSchedule.findUniqueOrThrow({ where: { id: second.scheduleId } })).status,
    ).toBe("PUBLISHED");
    expect(await publishedVideoForArticle(db, articleId)).toMatchObject({ videoId });
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "youtube.published", actorId: admin.id },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.metadata).toMatchObject({ videoId, privacy: "public" });
  });

  it("an approval whose release keeps failing can be withdrawn, and approved again", async () => {
    await makePrivate(db, provider(), admin, videoRowId, env);
    const { scheduleId } = await publish();
    const jobId = await jobOf("PUBLISH", videoRowId);
    // People who cannot publish cannot stop or restart a release either.
    await expect(cancelJob(db, editor, jobId)).rejects.toThrow(/cannot cancel this job/);
    fake.failNext({ match: /videos\?part=status$/, method: "PUT", status: 503, times: 3 });
    expect(await runJob(db, jobId, handlers())).toBe("retry");
    expect(await runJob(db, jobId, handlers())).toBe("retry");
    expect(await runJob(db, jobId, handlers())).toBe("failed");
    await expect(retryJob(db, editor, jobId)).rejects.toThrow(/cannot retry this job/);
    await expect(publish()).rejects.toThrow(/already approved. Cancel it first/);
    await makePrivate(db, provider(), admin, videoRowId, env);
    const cancelled = await db.publicationSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(cancelled.status).toBe("CANCELLED");
    await publish();
    expect(await runJob(db, await jobOf("PUBLISH", videoRowId), handlers())).toBe("succeeded");
    expect(await publishedVideoForArticle(db, articleId)).toMatchObject({ videoId });
  });

  it("does not show a video on the site that was made public outside HISTORYVERSE", async () => {
    const short = await db.youTubeVideo.findFirstOrThrow({ where: { renderId: vertical } });
    fake.videos.get(short.videoId!)!.status.privacyStatus = "public";
    const { notes } = await syncVideo(db, provider(), storage, short.id, { env });
    expect(notes).toEqual([expect.stringMatching(/no publication was approved here/)]);
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: short.id } });
    expect(row.privacy).toBe("PUBLIC");
    expect(await db.publicationSchedule.count({ where: { youtubeVideoId: short.id } })).toBe(0);
  });

  it("notices a video deleted on YouTube", async () => {
    const short = await db.youTubeVideo.findFirstOrThrow({ where: { renderId: vertical } });
    fake.videos.delete(short.videoId!);
    await syncVideo(db, provider(), storage, short.id, { env });
    const row = await db.youTubeVideo.findUniqueOrThrow({ where: { id: short.id } });
    expect(row.verifiedAt).toBeNull();
    expect(row.error).toMatch(/YouTube no longer has this video/);
  });
});

describe("losing and removing access", () => {
  it("says so when Google withdraws the authorisation", async () => {
    fake.revokeAll();
    const channel = (await getChannel(db))!;
    await expect(
      accessTokenFor(db, provider(), channel, env, Date.now() + 2 * 3600_000),
    ).rejects.toThrow(YouTubeAuthError);
    expect((await getChannel(db))!.verifiedAt).toBeNull();
    const row = await db.youTubeVideo.findFirstOrThrow({ where: { renderId: landscape } });
    await db.youTubeChannel.update({
      where: { id: channel.id },
      data: { tokenExpiresAt: new Date(0) },
    });
    await expect(makePrivate(db, provider(), admin, row.id, env)).rejects.toThrow(
      /Connect the channel again/,
    );
  });

  it("reconnects the same channel, then disconnects: revoked at Google and forgotten here", async () => {
    await connect();
    const channel = (await getChannel(db))!;
    expect(channel.verifiedAt).not.toBeNull();
    const refresh = open(env.AUTH_SECRET, "youtube-token", channel.refreshTokenEnc!);
    await expect(disconnectChannel(db, admin, provider(), env)).rejects.toThrow(
      /Only Super Administrators/,
    );
    expect(await disconnectChannel(db, owner, provider(), env)).toEqual({ revoked: true });
    expect(await getChannel(db)).toBeNull();
    const row = await db.youTubeChannel.findUniqueOrThrow({ where: { id: channel.id } });
    expect(row).toMatchObject({ accessTokenEnc: null, refreshTokenEnc: null, verifiedAt: null });
    // Google no longer accepts the old refresh token.
    await expect(provider().refresh(refresh)).rejects.toThrow(YouTubeAuthError);
    // Videos keep their link to the channel row.
    expect(await db.youTubeVideo.count({ where: { channelId: channel.id } })).toBeGreaterThan(0);
  });
});
