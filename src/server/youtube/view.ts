import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { FORMATS } from "@/server/video/render";
import { getChannel, getYouTubeStatus } from "./channel";
import { previewDescription, proposeMetadata, publicationProblems, uploadPlan } from "./videos";

const ACTIVE = ["QUEUED", "AWAITING_APPROVAL", "RUNNING"];

/** Links to YouTube exist only for real videos, never for the local test server's. */
const links = (videoId: string | null, test: boolean) =>
  videoId && !test
    ? {
        watch: `https://www.youtube.com/watch?v=${videoId}`,
        studio: `https://studio.youtube.com/video/${videoId}/edit`,
      }
    : null;

export async function getChannelView(db: PrismaClient) {
  const status = getYouTubeStatus();
  const [channel, last] = await Promise.all([
    getChannel(db),
    db.youTubeChannel.findFirst({
      orderBy: { updatedAt: "desc" },
      include: { connectedBy: { select: { name: true } } },
    }),
  ]);
  return {
    status,
    channel: channel
      ? {
          title: channel.title,
          channelId: channel.channelId,
          /** False when Google has withdrawn the authorisation: it must be connected again. */
          working: channel.verifiedAt !== null,
          connectedBy: last?.id === channel.id ? (last.connectedBy?.name ?? null) : null,
          connectedAt: channel.updatedAt.toISOString(),
          url:
            status.ok && !status.testServer
              ? `https://www.youtube.com/channel/${channel.channelId}`
              : null,
        }
      : null,
    /** A channel that was connected before and has since been disconnected. */
    previous: !channel && last ? last.title : null,
  };
}

async function videoRows(db: PrismaClient, where: { documentaryId?: string }, take: number) {
  const status = getYouTubeStatus();
  const test = status.ok && Boolean(status.testServer);
  const videos = await db.youTubeVideo.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
    include: {
      documentary: { select: { id: true, title: true } },
      render: { select: { format: true } },
      schedules: {
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { approvedBy: { select: { name: true } } },
      },
    },
  });
  const jobs = await db.productionJob.findMany({
    where: {
      type: { in: ["YOUTUBE_UPLOAD", "PUBLISH"] },
      OR: videos.map((v) => ({ input: { path: ["youtubeVideoId"], equals: v.id } })),
    },
    orderBy: { createdAt: "desc" },
  });
  const jobOf = (videoId: string, type: string) =>
    jobs.find(
      (j) => j.type === type && (j.input as { youtubeVideoId?: string }).youtubeVideoId === videoId,
    ) ?? null;
  return videos.map((v) => {
    const upload = jobOf(v.id, "YOUTUBE_UPLOAD");
    const publish = jobOf(v.id, "PUBLISH");
    const schedule = v.schedules[0] ?? null;
    const waiting = v.uploadStatus === "PENDING" || v.uploadStatus === "UPLOADING";
    return {
      id: v.id,
      documentary: v.documentary,
      format: v.render ? FORMATS[v.render.format].label : "render removed",
      title: v.title,
      description: v.description,
      tags: v.tags,
      videoId: v.videoId,
      links: links(v.videoId, test),
      privacy: v.privacy,
      uploadStatus: v.uploadStatus,
      uploadProgress: v.uploadProgress,
      processingStatus: v.processingStatus,
      verified: v.verifiedAt !== null,
      disclosed: v.syntheticMediaDisclosed,
      captionsUploaded: v.captionsUploaded,
      thumbnailSet: v.thumbnailSet,
      wantsThumbnail: v.thumbnailId !== null,
      inPlaylist: v.playlistId !== null,
      quotaUnits: v.quotaUnits,
      error: v.error,
      publishAt: v.publishAt?.toISOString() ?? null,
      publishedAt: v.publishedAt?.toISOString() ?? null,
      createdAt: v.createdAt.toISOString(),
      uploadJob: upload ? { status: upload.status, error: upload.error } : null,
      publishJob: publish ? { status: publish.status, error: publish.error } : null,
      /** The upload job stopped (retries used up or cancelled) before YouTube had the file. */
      interrupted: waiting && (!upload || !ACTIVE.includes(upload.status)),
      active:
        (waiting && Boolean(upload && ACTIVE.includes(upload.status))) ||
        v.uploadStatus === "PROCESSING" ||
        Boolean(publish && ACTIVE.includes(publish.status)),
      schedule: schedule
        ? {
            status: schedule.status,
            when: schedule.scheduledFor.toISOString(),
            approvedBy: schedule.approvedBy?.name ?? null,
          }
        : null,
    };
  });
}

/** The YouTube section of a documentary page. */
export async function getYouTubePanel(db: PrismaClient, documentaryId: string) {
  const [channel, videos, renders] = await Promise.all([
    getChannelView(db),
    videoRows(db, { documentaryId }, 20),
    db.videoRender.findMany({
      where: { documentaryId, status: "SUCCEEDED" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, format: true, createdAt: true },
    }),
  ]);
  // The newest finished render of each format that is not already on its way to YouTube.
  const live = await db.youTubeVideo.findMany({
    where: { documentaryId, uploadStatus: { not: "FAILED" } },
    select: { renderId: true },
  });
  const taken = new Set(live.map((v) => v.renderId));
  const seen = new Set<string>();
  const candidates = renders.filter((r) => {
    if (seen.has(r.format)) return false;
    seen.add(r.format);
    return !taken.has(r.id);
  });
  const uploadable = [];
  for (const r of candidates) {
    const plan = await uploadPlan(db, r.id);
    const proposed = proposeMetadata(plan);
    uploadable.push({
      renderId: r.id,
      format: FORMATS[r.format].label,
      renderedAt: r.createdAt.toISOString(),
      problems: plan.problems,
      warnings: plan.warnings,
      proposed,
      description: previewDescription(plan, proposed.intro),
    });
  }
  const withProblems = [];
  for (const v of videos) {
    const releasable = v.videoId && v.privacy === "PRIVATE" && v.uploadStatus === "UPLOADED";
    withProblems.push({
      ...v,
      publicationProblems: releasable ? (await publicationProblems(db, v.id)).problems : [],
    });
  }
  return {
    channel,
    uploadable,
    videos: withProblems,
    active: videos.some((v) => v.active),
  };
}

/** YouTube Studio: the channel, every video, and documentaries with something to upload. */
export async function getYouTubeOverview(db: PrismaClient) {
  const [channel, videos, ready, unitsToday] = await Promise.all([
    getChannelView(db),
    videoRows(db, {}, 50),
    db.documentary.findMany({
      where: {
        renders: { some: { status: "SUCCEEDED" } },
        youtubeVideos: { none: { uploadStatus: { not: "FAILED" } } },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, title: true },
    }),
    db.youTubeVideo.count({ where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } } }),
  ]);
  return {
    channel,
    videos,
    ready,
    uploadsLastDay: unitsToday,
    active: videos.some((v) => v.active),
  };
}
