import "server-only";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { siteConfig } from "@/config/site";
import { hasPermission, isRole, type Role } from "@/lib/auth/roles";
import { articlePath } from "@/lib/content/paths";
import type { Manifest } from "@/lib/video/manifest";
import {
  buildChapters,
  buildDescription,
  buildTitle,
  metadataProblems,
  normalizeTags,
} from "@/lib/youtube/metadata";
import { recordAudit } from "@/server/audit";
import { open, seal } from "@/server/crypto/secret-box";
import { BEAT_LABELS, type Beat } from "@/server/documentary/structure";
import { getServerEnv, type ServerEnv } from "@/server/env";
import { cancelJob, createJob, JobServiceError, userIdOf } from "@/server/jobs/service";
import { JobCancelledError, PermanentJobError, type JobHandler } from "@/server/jobs/types";
import type {
  PublishedVideoState,
  StorageProvider,
  VideoPublishingProvider,
} from "@/server/providers/contracts";
import { renderPlan } from "@/server/video/render";
import { accessTokenFor, getChannel, YouTubeError } from "./channel";
import { QUOTA, UPLOAD_CHUNK_BYTES, YouTubeApiError, YouTubeAuthError } from "./client";

type Actor = { id: string; email?: string | null; role: Role };

const PRIVACY = { private: "PRIVATE", unlisted: "UNLISTED", public: "PUBLIC" } as const;

/** Everything an upload of this render needs, and what stands in its way. */
export async function uploadPlan(db: PrismaClient, renderId: string) {
  const render = await db.videoRender.findUnique({
    where: { id: renderId },
    include: {
      script: { include: { scenes: { orderBy: { position: "asc" } } } },
      documentary: {
        include: {
          article: {
            select: {
              id: true,
              slug: true,
              template: true,
              status: true,
              summary: true,
              title: true,
              tags: { select: { name: true } },
            },
          },
          primaryEntity: { select: { name: true } },
          thumbnails: { where: { isSelected: true }, take: 1 },
        },
      },
    },
  });
  if (!render) throw new YouTubeError("Render not found.");
  const doc = render.documentary;
  const problems: string[] = [];
  const warnings: string[] = [];
  if (render.status !== "SUCCEEDED" || !render.storageKey) {
    problems.push("This render did not finish.");
  }
  // The manifest of exactly this render (older renders kept it on the documentary only).
  const fallback = doc.manifest as unknown as Manifest | null;
  const manifest =
    (render.manifest as unknown as Manifest | null) ??
    (fallback?.render?.id === render.id ? fallback : null);
  if (!manifest) problems.push("This render has no source and licence manifest. Render again.");

  const plan = await renderPlan(db, doc.id);
  if (!plan.script || plan.script.id !== render.scriptId) {
    problems.push("A newer script was approved after this render. Render again.");
  }
  // Pictures may have lost their approval or licence since the render was made.
  problems.push(...plan.problems);
  for (const n of manifest?.narration ?? []) {
    if (!n.voiceLicense)
      problems.push(`The narration of scene ${n.scene} has no stated voice licence.`);
  }

  const captions = await db.videoAsset.findFirst({
    where: {
      documentaryId: doc.id,
      kind: "SUBTITLES",
      mimeType: "application/x-subrip",
      title: { endsWith: `for render ${render.id}` },
    },
  });
  if (!captions) warnings.push("No caption file was found for this render.");
  const thumbnail = doc.thumbnails[0] ?? null;
  if (!thumbnail) warnings.push("No thumbnail is chosen; YouTube will pick a frame.");
  const article = doc.article;
  const path = article?.status === "PUBLISHED" ? articlePath(article.template, article.slug) : null;
  const articleUrl = path ? new URL(path, siteConfig.url).toString() : null;
  if (article?.status !== "PUBLISHED") {
    warnings.push(
      "The article is not published, so the description cannot link to it, and the video cannot be made public yet.",
    );
  } else if (!articleUrl) {
    warnings.push(
      "This kind of article has no public page yet, so the description does not link to it.",
    );
  }
  if (articleUrl && ["localhost", "127.0.0.1"].includes(new URL(articleUrl).hostname)) {
    warnings.push(
      "The article link in the description points to this computer. Set NEXT_PUBLIC_SITE_URL to the site's public address before uploading.",
    );
  }
  const chapters = buildChapters(
    (render.script?.scenes ?? []).map((s) => ({
      label: BEAT_LABELS[s.beat as Beat] ?? "Part",
      seconds: Number(s.durationSeconds),
    })),
  );
  return { render, doc, manifest, problems, warnings, captions, thumbnail, articleUrl, chapters };
}

type Plan = Awaited<ReturnType<typeof uploadPlan>>;

/** The metadata proposed for an upload; the administrator may change the title, opening and tags. */
export function proposeMetadata(plan: Plan) {
  const { doc } = plan;
  return {
    title: buildTitle(doc.title),
    intro: (doc.description ?? doc.article?.summary ?? "").trim(),
    tags: normalizeTags([
      ...(doc.primaryEntity ? [doc.primaryEntity.name] : []),
      ...(doc.article?.tags.map((t) => t.name) ?? []),
      "history",
      "documentary",
    ]),
    mustDisclose: Boolean(plan.manifest?.containsAiReconstruction),
  };
}

function describe(plan: Plan, intro: string) {
  return buildDescription({
    intro,
    articleUrl: plan.articleUrl,
    chapters: plan.chapters,
    durationSeconds: Number(plan.render.durationSeconds ?? 0),
    manifest: plan.manifest!,
    siteName: siteConfig.name,
  });
}

/** The description exactly as it would be sent, for the preview in the Studio. */
export function previewDescription(plan: Plan, intro: string) {
  return plan.manifest ? describe(plan, intro) : null;
}

/**
 * An administrator sends a finished render to YouTube. This is the approval to upload: the video
 * is uploaded PRIVATE and stays private until a separate publication is approved.
 */
export async function prepareUpload(
  db: PrismaClient,
  storage: StorageProvider,
  actor: Actor,
  input: { renderId: string; title: string; intro: string; tags: string[]; disclose: boolean },
  env: ServerEnv = getServerEnv().env,
) {
  if (!hasPermission(actor.role, "youtube:upload")) {
    throw new YouTubeError("Only administrators upload to YouTube.");
  }
  const channel = await getChannel(db);
  if (!channel?.verifiedAt) {
    throw new YouTubeError("No YouTube channel is connected. Connect one in YouTube Studio first.");
  }
  const plan = await uploadPlan(db, input.renderId);
  if (plan.problems.length > 0)
    throw new YouTubeError(`Cannot upload yet: ${plan.problems.join(" ")}`);
  if ((await storage.size(plan.render.storageKey!)) === null) {
    throw new YouTubeError("The video file is missing from storage. Render again.");
  }
  const title = buildTitle(input.title);
  const tags = normalizeTags(input.tags);
  const built = describe(plan, input.intro);
  const problems = [
    ...built.problems,
    ...metadataProblems({ title, description: built.text, tags }),
  ];
  if (problems.length > 0) throw new YouTubeError(problems.join(" "));
  // Reconstructions are realistic generated scenes: YouTube requires the disclosure. It can be
  // added for other reasons, never removed.
  const containsSyntheticMedia = Boolean(plan.manifest!.containsAiReconstruction) || input.disclose;

  let video;
  try {
    video = await db.youTubeVideo.create({
      data: {
        documentaryId: plan.doc.id,
        channelId: channel.id,
        renderId: plan.render.id,
        title,
        description: built.text,
        tags,
        chapters: plan.chapters as unknown as Prisma.InputJsonArray,
        language: plan.render.script?.language ?? plan.doc.language,
        thumbnailId: plan.thumbnail?.id ?? null,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new YouTubeError("This render is already uploaded or being uploaded.");
    }
    throw error;
  }
  try {
    const { queued } = await createJob(db, actor, {
      projectId: plan.doc.projectId,
      type: "YOUTUBE_UPLOAD",
      input: {
        youtubeVideoId: video.id,
        containsSyntheticMedia,
        categoryId: env.YOUTUBE_CATEGORY_ID,
        playlistId: env.YOUTUBE_PLAYLIST_ID ?? null,
      },
      subject: { key: "youtubeVideoId", value: video.id },
    });
    await db.documentary.update({
      where: { id: plan.doc.id },
      data: { status: "READY_FOR_UPLOAD" },
    });
    await recordAudit({
      action: "youtube.upload_approved",
      actor,
      target: { type: "youtube_video", id: video.id },
      metadata: {
        documentaryId: plan.doc.id,
        renderId: plan.render.id,
        channelId: channel.channelId,
        containsSyntheticMedia,
        privacy: "private",
      },
    });
    return { id: video.id, queued, omittedSources: built.omittedSources };
  } catch (error) {
    await db.youTubeVideo.update({
      where: { id: video.id },
      data: { uploadStatus: "FAILED", error: "Could not be queued." },
    });
    if (error instanceof JobServiceError) throw new YouTubeError(error.message);
    throw error;
  }
}

const jobFor = (db: PrismaClient, type: "YOUTUBE_UPLOAD" | "PUBLISH", videoRowId: string) =>
  db.productionJob.findFirst({
    where: { type, input: { path: ["youtubeVideoId"], equals: videoRowId } },
    orderBy: { createdAt: "desc" },
  });

/** Give up an upload that never reached YouTube, so the render can be sent again. */
export async function abandonUpload(db: PrismaClient, actor: Actor, videoRowId: string) {
  if (!hasPermission(actor.role, "youtube:upload")) {
    throw new YouTubeError("Only administrators manage uploads.");
  }
  const video = await db.youTubeVideo.findUnique({ where: { id: videoRowId } });
  if (!video) throw new YouTubeError("Upload not found.");
  if (video.videoId) {
    throw new YouTubeError(
      "This video is on YouTube. Remove it in YouTube Studio if it is not wanted.",
    );
  }
  const job = await jobFor(db, "YOUTUBE_UPLOAD", video.id);
  if (job && ["QUEUED", "AWAITING_APPROVAL", "RUNNING"].includes(job.status)) {
    await cancelJob(db, actor, job.id).catch(() => undefined);
  }
  await db.youTubeVideo.update({
    where: { id: video.id },
    data: {
      uploadStatus: "FAILED",
      uploadSessionEnc: null,
      error: "Abandoned before the upload finished.",
    },
  });
  await recordAudit({
    action: "youtube.upload_abandoned",
    actor,
    target: { type: "youtube_video", id: video.id },
  });
}

/** Turn API failures into the job runner's vocabulary. */
function asJobError(error: unknown): Error {
  if (error instanceof YouTubeAuthError) return new PermanentJobError(error.message);
  if (error instanceof YouTubeApiError && !error.retryable)
    return new PermanentJobError(error.message);
  return error instanceof Error ? error : new Error("Unexpected error.");
}

/**
 * Read the video back from YouTube and record only what YouTube says: channel, privacy,
 * processing, disclosure. Then send what is still missing (captions, playlist, thumbnail).
 * A failure of one of those never undoes the upload; it is recorded and can be tried again.
 */
export async function syncVideo(
  db: PrismaClient,
  provider: VideoPublishingProvider,
  storage: StorageProvider,
  videoRowId: string,
  options: { playlistId?: string | null; env?: ServerEnv; now?: Date } = {},
) {
  const env = options.env ?? getServerEnv().env;
  const now = options.now ?? new Date();
  const video = await db.youTubeVideo.findUnique({
    where: { id: videoRowId },
    include: { channel: true, render: true, schedules: { where: { status: "APPROVED" } } },
  });
  if (!video) throw new YouTubeError("Video not found.");
  if (!video.videoId) return { state: null as PublishedVideoState | null, notes: [] as string[] };
  const token = await accessTokenFor(db, provider, video.channel, env, now.getTime());
  let quota = QUOTA.list;
  const state = await provider.getVideo(token, video.videoId);
  if (!state || state.uploadStatus === "deleted") {
    await db.youTubeVideo.update({
      where: { id: video.id },
      data: {
        verifiedAt: null,
        processingStatus: null,
        quotaUnits: { increment: quota },
        error: "YouTube no longer has this video (it was deleted or moved to another account).",
      },
    });
    return { state: null, notes: ["YouTube no longer has this video."] };
  }
  if (state.channelId !== video.channel.channelId) {
    await db.youTubeVideo.update({
      where: { id: video.id },
      data: {
        verifiedAt: null,
        quotaUnits: { increment: quota },
        error: "YouTube reports this video on a different channel than the connected one.",
      },
    });
    return { state, notes: ["The video is on a different channel."] };
  }

  const notes: string[] = [];
  const failed = state.uploadStatus === "failed" || state.uploadStatus === "rejected";
  const processed = state.uploadStatus === "processed" || state.processingStatus === "succeeded";
  if (failed) {
    notes.push(
      `YouTube ${state.uploadStatus === "rejected" ? "rejected" : "could not process"} the video (${state.rejectionReason ?? state.failureReason ?? "no reason given"}).`,
    );
  }

  let captionsUploaded = video.captionsUploaded;
  let thumbnailSet = video.thumbnailSet;
  let playlistId = video.playlistId;
  const extra = async (what: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      if (error instanceof YouTubeAuthError) throw error;
      notes.push(`${what}: ${error instanceof Error ? error.message : "failed"}`);
    }
  };
  if (!failed) {
    if (!captionsUploaded && video.renderId) {
      const srt = await db.videoAsset.findFirst({
        where: {
          documentaryId: video.documentaryId,
          kind: "SUBTITLES",
          mimeType: "application/x-subrip",
          title: { endsWith: `for render ${video.renderId}` },
        },
      });
      const body = srt ? await storage.get(srt.storageKey) : null;
      if (body) {
        await extra("Captions", async () => {
          quota += QUOTA.captions;
          await provider.insertCaptions(token, video.videoId!, {
            language: video.language,
            name: "",
            body,
          });
          captionsUploaded = true;
        });
      }
    }
    const wantedPlaylist = options.playlistId ?? null;
    if (wantedPlaylist && !playlistId) {
      await extra("Playlist", async () => {
        quota += QUOTA.playlistItem;
        await provider.addToPlaylist(token, wantedPlaylist, video.videoId!);
        playlistId = wantedPlaylist;
      });
    }
    // YouTube asks for the thumbnail of a Short only once processing has finished.
    const vertical = video.render ? video.render.height > video.render.width : false;
    if (!thumbnailSet && video.thumbnailId && (processed || !vertical)) {
      const thumb = await db.thumbnail.findUnique({ where: { id: video.thumbnailId } });
      const jpeg = thumb?.storageKey ? await storage.get(thumb.storageKey) : null;
      if (jpeg) {
        await extra("Thumbnail", async () => {
          quota += QUOTA.thumbnail;
          await provider.setThumbnail(token, video.videoId!, jpeg);
          thumbnailSet = true;
        });
      }
    }
  }

  const privacy = PRIVACY[state.privacyStatus];
  const becamePublic = privacy !== "PRIVATE" && video.privacy === "PRIVATE";
  const schedule = video.schedules[0] ?? null;
  if (becamePublic && !schedule) {
    notes.push(
      "YouTube shows this video as no longer private, but no publication was approved here. It is not shown on the site.",
    );
  }
  const publishAt = state.publishAt ? new Date(state.publishAt) : null;
  await db.$transaction(async (tx) => {
    await tx.youTubeVideo.update({
      where: { id: video.id },
      data: {
        verifiedAt: video.verifiedAt ?? now,
        privacy,
        publishAt: privacy === "PRIVATE" ? publishAt : null,
        processingStatus: state.processingStatus,
        uploadStatus: failed ? "FAILED" : processed ? "UPLOADED" : "PROCESSING",
        syntheticMediaDisclosed: state.containsSyntheticMedia === true,
        captionsUploaded,
        thumbnailSet,
        playlistId,
        quotaUnits: { increment: quota },
        error: notes.length > 0 ? notes.join(" ").slice(0, 1000) : null,
        ...(becamePublic ? { publishedAt: now } : {}),
      },
    });
    if (becamePublic && schedule) {
      // A scheduled video that YouTube has now released.
      await tx.publicationSchedule.update({
        where: { id: schedule.id },
        data: { status: "PUBLISHED", publishedAt: now },
      });
      await tx.documentary.update({
        where: { id: video.documentaryId },
        data: { status: "PUBLISHED", publishedAt: now },
      });
    } else if (!failed && privacy === "PRIVATE") {
      await tx.documentary.updateMany({
        where: {
          id: video.documentaryId,
          status: { in: ["READY_FOR_UPLOAD", "RENDERED", "PRIVATE_UPLOADED", "SCHEDULED"] },
        },
        data: { status: publishAt && publishAt > now ? "SCHEDULED" : "PRIVATE_UPLOADED" },
      });
    }
  });
  if (becamePublic && schedule) {
    await recordAudit({
      action: "youtube.published",
      target: { type: "youtube_video", id: video.id },
      metadata: {
        videoId: video.videoId,
        privacy,
        scheduleId: schedule.id,
        by: "youtube-schedule",
      },
    });
  }
  return { state, notes };
}

/**
 * The YOUTUBE_UPLOAD job: a resumable upload in chunks read from storage, always private.
 * The video id is saved the moment YouTube returns it, and everything else is then read back
 * from YouTube. An interrupted upload continues from where YouTube says it stopped.
 */
export function createYouTubeUploadHandler(
  getProvider: () => VideoPublishingProvider,
  getStorage: () => StorageProvider,
  options: { env?: () => ServerEnv; pollMs?: number; polls?: number; chunkBytes?: number } = {},
): JobHandler {
  return async (ctx) => {
    const { db } = ctx;
    const env = options.env?.() ?? getServerEnv().env;
    const storage = getStorage();
    const id = String(ctx.input.youtubeVideoId ?? "");
    const video = await db.youTubeVideo.findUnique({
      where: { id },
      include: { channel: true, render: true },
    });
    if (!video) throw new PermanentJobError("The upload no longer exists.");
    if (video.uploadStatus === "FAILED" && !video.videoId) {
      throw new PermanentJobError("This upload was abandoned.");
    }
    const fail = async (message: string) => {
      await db.youTubeVideo.update({
        where: { id: video.id },
        data: { uploadStatus: "FAILED", uploadSessionEnc: null, error: message.slice(0, 1000) },
      });
      return new PermanentJobError(message);
    };
    const provider = getProvider();
    const playlistId = (ctx.input.playlistId as string | null) ?? null;
    let videoId = video.videoId;

    try {
      if (!videoId) {
        const render = video.render;
        if (!render?.storageKey) throw await fail("The render no longer exists.");
        const plan = await uploadPlan(db, render.id);
        if (plan.problems.length > 0) throw await fail(`Cannot upload: ${plan.problems.join(" ")}`);
        const size = await storage.size(render.storageKey);
        if (!size) throw await fail("The video file is missing from storage.");
        const token = await accessTokenFor(db, provider, video.channel, env);

        let sessionUri = video.uploadSessionEnc
          ? open(env.AUTH_SECRET, "youtube-upload-session", video.uploadSessionEnc)
          : null;
        let offset = 0;
        let done: { id: string; privacyStatus: string } | null = null;
        if (sessionUri) {
          const status = await provider.uploadStatus(token, sessionUri, size);
          if (!status) sessionUri = null;
          else if (status.done) done = status.video;
          else offset = status.uploadedBytes;
        }
        if (!sessionUri) {
          await ctx.progress(1, "Starting a private upload");
          const started = await provider.startUpload(
            token,
            {
              title: video.title,
              description: video.description,
              tags: video.tags,
              categoryId: String(ctx.input.categoryId ?? env.YOUTUBE_CATEGORY_ID),
              language: video.language,
              privacyStatus: "private",
              containsSyntheticMedia: Boolean(ctx.input.containsSyntheticMedia),
            },
            size,
            "video/mp4",
          );
          sessionUri = started.sessionUri;
          await db.youTubeVideo.update({
            where: { id: video.id },
            data: {
              uploadStatus: "UPLOADING",
              uploadProgress: 0,
              error: null,
              uploadSessionEnc: seal(env.AUTH_SECRET, "youtube-upload-session", sessionUri),
            },
          });
        }
        const chunkBytes = options.chunkBytes ?? UPLOAD_CHUNK_BYTES;
        while (!done) {
          if (await ctx.isCancelled()) {
            await fail("Cancelled before the upload finished.");
            throw new JobCancelledError();
          }
          const end = Math.min(size, offset + chunkBytes) - 1;
          const chunk = await storage.getRange(render.storageKey, offset, end);
          if (!chunk || chunk.byteLength !== end - offset + 1) {
            throw await fail("The video file changed or disappeared during the upload.");
          }
          const result = await provider.uploadChunk(token, sessionUri, chunk, offset, size);
          if (result.done) done = result.video;
          else {
            if (result.uploadedBytes <= offset) {
              throw new Error(
                "YouTube did not accept the last part (503); the upload will resume.",
              );
            }
            offset = result.uploadedBytes;
            const percent = Math.min(99, Math.floor((offset / size) * 100));
            await db.youTubeVideo.update({
              where: { id: video.id },
              data: { uploadProgress: percent },
            });
            await ctx.progress(Math.min(90, percent * 0.9), `Uploading (${percent}%)`);
          }
        }
        // Record YouTube's id before anything else can go wrong.
        videoId = done.id;
        await db.youTubeVideo.update({
          where: { id: video.id },
          data: {
            videoId,
            uploadSessionEnc: null,
            uploadStatus: "PROCESSING",
            uploadProgress: 100,
          },
        });
        await recordAudit({
          action: "youtube.uploaded",
          target: { type: "youtube_video", id: video.id },
          metadata: { videoId, privacyReported: done.privacyStatus, bytes: size },
        });
        if (done.privacyStatus !== "private") {
          // Never expected: put it back to private at once and say so loudly.
          await provider.setPrivacy(token, videoId, { privacyStatus: "private", publishAt: null });
          await recordAudit({
            action: "youtube.unexpected_privacy_corrected",
            target: { type: "youtube_video", id: video.id },
            metadata: { videoId, reported: done.privacyStatus },
          });
        }
      }

      await ctx.progress(92, "Checking the video on YouTube");
      let synced = await syncVideo(db, provider, storage, video.id, { playlistId, env });
      const polls = options.polls ?? 20;
      for (let i = 0; i < polls; i++) {
        const s = synced.state;
        if (!s || s.processingStatus !== "processing" || s.uploadStatus !== "uploaded") break;
        if (await ctx.isCancelled()) break;
        await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 15_000));
        synced = await syncVideo(db, provider, storage, video.id, { playlistId, env });
      }
      const final = await db.youTubeVideo.findUniqueOrThrow({ where: { id: video.id } });
      return {
        output: {
          videoId,
          privacy: final.privacy,
          uploadStatus: final.uploadStatus,
          processingStatus: final.processingStatus,
          captionsUploaded: final.captionsUploaded,
          thumbnailSet: final.thumbnailSet,
          notes: synced.notes,
        },
      };
    } catch (error) {
      if (error instanceof JobCancelledError || error instanceof PermanentJobError) {
        // `fail` already recorded it, unless the video is on YouTube: then the row keeps its id.
        if (error instanceof PermanentJobError && !videoId) await fail(error.message);
        throw error;
      }
      const jobError = asJobError(error);
      if (jobError instanceof PermanentJobError) {
        if (videoId) {
          await db.youTubeVideo.update({
            where: { id: video.id },
            data: { error: jobError.message.slice(0, 1000) },
          });
        } else await fail(jobError.message);
      }
      throw jobError;
    }
  };
}

/** What stands between a private, uploaded video and its release. */
export async function publicationProblems(db: PrismaClient, videoRowId: string) {
  const video = await db.youTubeVideo.findUnique({
    where: { id: videoRowId },
    include: {
      documentary: { include: { article: { select: { status: true, title: true } } } },
      channel: true,
      schedules: { where: { status: { in: ["PENDING_APPROVAL", "APPROVED"] } } },
    },
  });
  if (!video) throw new YouTubeError("Video not found.");
  const problems: string[] = [];
  if (!video.videoId || !video.verifiedAt) problems.push("YouTube has not confirmed this video.");
  if (video.uploadStatus !== "UPLOADED") problems.push("YouTube has not finished processing it.");
  if (!video.channel.refreshTokenEnc) problems.push("The YouTube channel is not connected.");
  if (video.schedules.length > 0)
    problems.push("A publication is already approved. Cancel it first.");
  const article = video.documentary.article;
  if (!article) problems.push("The documentary's article no longer exists.");
  else if (article.status !== "PUBLISHED") {
    problems.push(`The article “${article.title}” must be published first.`);
  }
  if (video.renderId) {
    const plan = await uploadPlan(db, video.renderId);
    problems.push(...plan.problems);
    if (plan.manifest?.containsAiReconstruction && !video.syntheticMediaDisclosed) {
      problems.push(
        "The film contains AI reconstructions, but YouTube does not show the altered-content disclosure as set.",
      );
    }
  } else problems.push("The render of this video no longer exists.");
  return { video, problems };
}

/**
 * An administrator approves releasing a video: now, or at a time YouTube itself will honour.
 * The approval is recorded as a PublicationSchedule before anything is sent.
 */
export async function requestPublication(
  db: PrismaClient,
  actor: Actor,
  videoRowId: string,
  input: { privacy: "PUBLIC" | "UNLISTED"; when: Date | null; confirmed: boolean },
  now = new Date(),
) {
  if (!hasPermission(actor.role, "youtube:publish")) {
    throw new YouTubeError("Only administrators publish videos.");
  }
  if (!input.confirmed) {
    throw new YouTubeError("Confirm that you watched the private video and approve its release.");
  }
  if (input.privacy !== "PUBLIC" && input.privacy !== "UNLISTED") {
    throw new YouTubeError("Choose public or unlisted.");
  }
  const { video, problems } = await publicationProblems(db, videoRowId);
  if (video.privacy !== "PRIVATE") problems.unshift("This video is not private any more.");
  if (input.when) {
    if (Number.isNaN(input.when.getTime())) throw new YouTubeError("Choose a valid date and time.");
    if (input.privacy !== "PUBLIC") problems.push("Only public releases can be scheduled.");
    if (video.publishedAt)
      problems.push("YouTube cannot schedule a video that was published before.");
    if (input.when.getTime() < now.getTime() + 15 * 60_000) {
      problems.push("Schedule at least 15 minutes ahead, or publish now.");
    }
    if (input.when.getTime() > now.getTime() + 366 * 86_400_000) {
      problems.push("Schedule within the next year.");
    }
  }
  if (problems.length > 0) throw new YouTubeError(`Cannot publish yet: ${problems.join(" ")}`);

  const schedule = await db.publicationSchedule.create({
    data: {
      youtubeVideoId: video.id,
      scheduledFor: input.when ?? now,
      status: "APPROVED",
      createdById: userIdOf(actor),
      approvedById: userIdOf(actor),
      approvedAt: now,
    },
  });
  try {
    const { queued } = await createJob(db, actor, {
      projectId: video.documentary.projectId,
      type: "PUBLISH",
      input: {
        youtubeVideoId: video.id,
        scheduleId: schedule.id,
        privacy: input.privacy,
        publishAt: input.when?.toISOString() ?? null,
      },
      subject: { key: "youtubeVideoId", value: video.id },
    });
    await recordAudit({
      action: "youtube.publication_approved",
      actor,
      target: { type: "youtube_video", id: video.id },
      metadata: {
        videoId: video.videoId,
        scheduleId: schedule.id,
        privacy: input.privacy,
        publishAt: input.when?.toISOString() ?? null,
      },
    });
    return { scheduleId: schedule.id, queued };
  } catch (error) {
    await db.publicationSchedule.update({ where: { id: schedule.id }, data: { status: "FAILED" } });
    if (error instanceof JobServiceError) throw new YouTubeError(error.message);
    throw error;
  }
}

/**
 * The PUBLISH job: carry out an approved release. Every check runs again, as the approver, who
 * must still hold the permission. The result is taken from YouTube's answer, never assumed.
 */
export function createPublishHandler(
  getProvider: () => VideoPublishingProvider,
  options: { env?: () => ServerEnv } = {},
): JobHandler {
  return async (ctx) => {
    const { db } = ctx;
    const env = options.env?.() ?? getServerEnv().env;
    const scheduleId = String(ctx.input.scheduleId ?? "");
    const schedule = await db.publicationSchedule.findUnique({
      where: { id: scheduleId },
      include: { approvedBy: { select: { id: true, email: true, role: true } } },
    });
    if (!schedule?.youtubeVideoId) throw new PermanentJobError("The approval no longer exists.");
    if (schedule.status !== "APPROVED") {
      throw new PermanentJobError("This publication is no longer approved.");
    }
    const refuse = async (message: string) => {
      await db.publicationSchedule.update({
        where: { id: schedule.id },
        data: { status: "FAILED" },
      });
      await recordAudit({
        action: "youtube.publication_failed",
        target: { type: "youtube_video", id: schedule.youtubeVideoId! },
        metadata: { scheduleId: schedule.id, reason: message },
      });
      return new PermanentJobError(message);
    };
    const approver = schedule.approvedBy;
    if (!approver || !isRole(approver.role) || !hasPermission(approver.role, "youtube:publish")) {
      throw await refuse("The approving administrator no longer has permission to publish.");
    }
    const { video, problems } = await publicationProblems(db, schedule.youtubeVideoId);
    const blocking = problems.filter((p) => !p.startsWith("A publication is already approved"));
    if (video.privacy !== "PRIVATE") blocking.push("The video is not private any more.");
    if (blocking.length > 0) throw await refuse(`Cannot publish: ${blocking.join(" ")}`);

    const target = ctx.input.privacy === "UNLISTED" ? "unlisted" : "public";
    const publishAt = typeof ctx.input.publishAt === "string" ? ctx.input.publishAt : null;
    const provider = getProvider();
    let state: PublishedVideoState;
    try {
      const token = await accessTokenFor(db, provider, video.channel, env);
      await ctx.progress(30, publishAt ? "Scheduling on YouTube" : "Publishing on YouTube");
      state = await provider.setPrivacy(
        token,
        video.videoId!,
        publishAt
          ? { privacyStatus: "private", publishAt }
          : { privacyStatus: target, publishAt: null },
      );
    } catch (error) {
      const jobError = asJobError(error);
      if (jobError instanceof PermanentJobError) throw await refuse(jobError.message);
      throw jobError;
    }
    const now = new Date();
    const quota = QUOTA.list + QUOTA.update;
    if (publishAt) {
      if (state.privacyStatus !== "private" && state.privacyStatus !== "public") {
        throw await refuse("YouTube did not accept the schedule.");
      }
      if (state.privacyStatus === "private" && !state.publishAt) {
        throw await refuse("YouTube did not record the scheduled time.");
      }
    } else if (state.privacyStatus !== target) {
      throw await refuse(`YouTube reports the video as ${state.privacyStatus}, not ${target}.`);
    }
    const released = state.privacyStatus !== "private";
    await db.$transaction([
      db.youTubeVideo.update({
        where: { id: video.id },
        data: {
          privacy: PRIVACY[state.privacyStatus],
          publishAt: released ? null : new Date(state.publishAt!),
          quotaUnits: { increment: quota },
          ...(released ? { publishedAt: now } : {}),
        },
      }),
      db.publicationSchedule.update({
        where: { id: schedule.id },
        data: released ? { status: "PUBLISHED", publishedAt: now } : {},
      }),
      db.documentary.update({
        where: { id: video.documentaryId },
        data: released ? { status: "PUBLISHED", publishedAt: now } : { status: "SCHEDULED" },
      }),
    ]);
    await recordAudit({
      action: released ? "youtube.published" : "youtube.scheduled",
      actor: { id: approver.id, email: approver.email, role: approver.role },
      target: { type: "youtube_video", id: video.id },
      metadata: {
        videoId: video.videoId,
        scheduleId: schedule.id,
        privacy: state.privacyStatus,
        publishAt: state.publishAt,
      },
    });
    return {
      output: { videoId: video.videoId, privacy: state.privacyStatus, publishAt: state.publishAt },
    };
  };
}

/**
 * Make a video private again, at once: withdraws a release or a schedule. Runs in the request
 * because a takedown should not wait in a queue.
 */
export async function makePrivate(
  db: PrismaClient,
  provider: VideoPublishingProvider,
  actor: Actor,
  videoRowId: string,
  env: ServerEnv = getServerEnv().env,
) {
  if (!hasPermission(actor.role, "youtube:publish")) {
    throw new YouTubeError("Only administrators change a video's visibility.");
  }
  const video = await db.youTubeVideo.findUnique({
    where: { id: videoRowId },
    include: {
      channel: true,
      schedules: { where: { status: { in: ["PENDING_APPROVAL", "APPROVED"] } } },
    },
  });
  if (!video?.videoId) throw new YouTubeError("This video is not on YouTube.");
  const job = await jobFor(db, "PUBLISH", video.id);
  if (job && ["QUEUED", "AWAITING_APPROVAL", "RUNNING"].includes(job.status)) {
    await cancelJob(db, actor, job.id).catch(() => undefined);
  }
  let state: PublishedVideoState;
  try {
    const token = await accessTokenFor(db, provider, video.channel, env);
    state = await provider.setPrivacy(token, video.videoId, {
      privacyStatus: "private",
      publishAt: null,
    });
  } catch (error) {
    throw new YouTubeError(
      error instanceof Error ? error.message : "YouTube could not be reached; nothing was changed.",
    );
  }
  if (state.privacyStatus !== "private") {
    throw new YouTubeError(`YouTube still reports the video as ${state.privacyStatus}.`);
  }
  await db.$transaction([
    db.youTubeVideo.update({
      where: { id: video.id },
      data: {
        privacy: "PRIVATE",
        publishAt: null,
        quotaUnits: { increment: QUOTA.list + QUOTA.update },
      },
    }),
    db.publicationSchedule.updateMany({
      where: { id: { in: video.schedules.map((s) => s.id) } },
      data: { status: "CANCELLED" },
    }),
    db.documentary.updateMany({
      where: { id: video.documentaryId, status: { in: ["PUBLISHED", "SCHEDULED"] } },
      data: { status: "PRIVATE_UPLOADED", publishedAt: null },
    }),
  ]);
  await recordAudit({
    action: "youtube.made_private",
    actor,
    target: { type: "youtube_video", id: video.id },
    metadata: { videoId: video.videoId, cancelledSchedules: video.schedules.length },
  });
}

/** Videos whose state on YouTube is still moving: processing, scheduled, or missing extras. */
export async function syncPendingVideos(
  db: PrismaClient,
  provider: VideoPublishingProvider,
  storage: StorageProvider,
  options: { env?: ServerEnv; now?: Date; playlistId?: string | null } = {},
) {
  const now = options.now ?? new Date();
  const due = await db.youTubeVideo.findMany({
    where: {
      videoId: { not: null },
      channel: { refreshTokenEnc: { not: null } },
      OR: [
        { uploadStatus: "PROCESSING" },
        { privacy: "PRIVATE", publishAt: { lte: now } },
        { uploadStatus: "UPLOADED", thumbnailSet: false, thumbnailId: { not: null } },
      ],
    },
    orderBy: { updatedAt: "asc" },
    take: 20,
    select: { id: true },
  });
  const result = { checked: 0, failed: [] as { id: string; reason: string }[] };
  for (const { id } of due) {
    try {
      await syncVideo(db, provider, storage, id, options);
      result.checked += 1;
    } catch (error) {
      result.failed.push({
        id,
        reason: error instanceof Error ? error.message.slice(0, 200) : "failed",
      });
      if (error instanceof YouTubeAuthError) break;
    }
  }
  return result;
}

/**
 * The video shown on a published article: public on YouTube, confirmed by YouTube, and released
 * through an approval recorded here.
 */
export async function publishedVideoForArticle(db: PrismaClient, articleId: string) {
  const video = await db.youTubeVideo.findFirst({
    where: {
      documentary: { articleId },
      privacy: "PUBLIC",
      videoId: { not: null },
      verifiedAt: { not: null },
      schedules: { some: { status: "PUBLISHED" } },
      render: { format: "LANDSCAPE_1080P" },
    },
    orderBy: { publishedAt: "desc" },
    select: { videoId: true, title: true, syntheticMediaDisclosed: true, publishedAt: true },
  });
  return video ? { ...video, videoId: video.videoId! } : null;
}

/** Released documentaries for the public pages, newest first, each with its article. */
export async function listPublishedVideos(db: PrismaClient, take = 24) {
  const videos = await db.youTubeVideo.findMany({
    where: {
      privacy: "PUBLIC",
      videoId: { not: null },
      verifiedAt: { not: null },
      schedules: { some: { status: "PUBLISHED" } },
      render: { format: "LANDSCAPE_1080P" },
      documentary: { article: { status: { in: ["PUBLISHED", "UPDATED"] }, deletedAt: null } },
    },
    orderBy: { publishedAt: "desc" },
    take,
    select: {
      videoId: true,
      title: true,
      publishedAt: true,
      syntheticMediaDisclosed: true,
      render: { select: { durationSeconds: true } },
      documentary: {
        select: { article: { select: { slug: true, template: true, title: true, summary: true } } },
      },
    },
  });
  return videos.flatMap((v) => {
    const article = v.documentary.article;
    const path = article ? articlePath(article.template, article.slug) : null;
    if (!article || !path) return [];
    return [
      {
        videoId: v.videoId!,
        title: v.title,
        publishedAt: v.publishedAt?.toISOString() ?? null,
        minutes: v.render?.durationSeconds
          ? Math.max(1, Math.round(Number(v.render.durationSeconds) / 60))
          : null,
        containsAiReconstruction: v.syntheticMediaDisclosed,
        article: { title: article.title, summary: article.summary, path },
      },
    ];
  });
}
