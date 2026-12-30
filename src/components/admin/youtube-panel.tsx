import type { Route } from "next";
import Link from "next/link";

import { JobStatus } from "@/components/admin/job-status";
import { AutoRefresh } from "@/components/admin/project-forms";
import {
  PublishForm,
  UploadForm,
  YouTubeButton,
  YouTubeNotices,
} from "@/components/admin/youtube-forms";
import { Badge } from "@/components/ui/badge";
import type { getYouTubePanel } from "@/server/youtube/view";

type Panel = Awaited<ReturnType<typeof getYouTubePanel>>;
export type VideoRow = Panel["videos"][number];

const utc = (iso: string) => new Date(iso).toUTCString().replace(" GMT", " UTC");

const uploadLabel: Record<string, string> = {
  PENDING: "waiting to upload",
  UPLOADING: "uploading",
  PROCESSING: "YouTube is processing it",
  UPLOADED: "on YouTube",
  FAILED: "failed",
};

/** Shown wherever YouTube calls go to the local test server instead of YouTube. */
export function TestServerBanner({ origin }: { origin: string }) {
  return (
    <p role="note" className="rounded-2xl border border-dashed border-pink p-3 text-sm">
      <strong>Test server.</strong> YouTube calls go to {origin}, a local stand-in used by automated
      tests. Nothing on this page is on YouTube.
    </p>
  );
}

/** What is known about one video, all of it as reported by YouTube. */
export function VideoFacts({ video }: { video: VideoRow | Omit<VideoRow, "publicationProblems"> }) {
  const privacy = video.privacy.toLowerCase();
  return (
    <div className="space-y-1 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full border px-2 py-0.5 font-mono text-xs ${
            video.uploadStatus === "FAILED"
              ? "border-destructive text-destructive"
              : video.privacy === "PUBLIC"
                ? "border-lime bg-lime text-lime-foreground"
                : ""
          }`}
        >
          {video.videoId && video.uploadStatus !== "FAILED"
            ? privacy
            : uploadLabel[video.uploadStatus]}
        </span>
        <span className="font-semibold">{video.title}</span>
        <span>· {video.format}</span>
        {video.uploadStatus === "UPLOADING" && <span>· {video.uploadProgress}%</span>}
        {video.videoId && video.uploadStatus === "PROCESSING" && <span>· still processing</span>}
        {video.disclosed && <Badge variant="reconstruction">Altered content disclosed</Badge>}
      </p>
      {video.videoId && (
        <p className="text-xs text-muted-foreground">
          Video id <span className="font-mono">{video.videoId}</span>
          {video.verified ? ", confirmed by YouTube" : ", not confirmed by YouTube"}
          {" · "}captions {video.captionsUploaded ? "added" : "not added"}
          {video.wantsThumbnail && ` · thumbnail ${video.thumbnailSet ? "set" : "not set yet"}`}
          {video.inPlaylist && " · in the playlist"}
          {` · ${video.quotaUnits} quota units used`}
        </p>
      )}
      {video.links && (
        <p className="flex flex-wrap gap-3">
          <a
            href={video.links.studio}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            Open in YouTube Studio (new tab)
          </a>
          <a
            href={video.links.watch}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            Watch on YouTube (new tab)
          </a>
        </p>
      )}
      {video.publishAt && (
        <p>
          Scheduled on YouTube for <strong>{utc(video.publishAt)}</strong>
          {video.schedule?.approvedBy && `, approved by ${video.schedule.approvedBy}`}.
        </p>
      )}
      {video.privacy !== "PRIVATE" && video.schedule?.status === "PUBLISHED" && (
        <p>
          Released{video.publishedAt && ` ${utc(video.publishedAt)}`}
          {video.schedule.approvedBy && `, approved by ${video.schedule.approvedBy}`}.
        </p>
      )}
      {video.error && <p className="text-destructive">{video.error}</p>}
      {video.uploadJob?.error && video.uploadStatus !== "UPLOADED" && !video.error && (
        <p className="text-destructive">{video.uploadJob.error}</p>
      )}
      {video.publishJob && ["QUEUED", "RUNNING", "FAILED"].includes(video.publishJob.status) && (
        <p className="flex flex-wrap items-center gap-2">
          Release: <JobStatus status={video.publishJob.status} />
          {video.publishJob.status === "FAILED" && video.publishJob.error && (
            <span className="text-destructive">{video.publishJob.error}</span>
          )}
        </p>
      )}
    </div>
  );
}

/** The documentary page's YouTube section: private upload, review, approved release. */
export function YouTubePanel({
  panel,
  canUpload,
  canPublish,
}: {
  panel: Panel;
  canUpload: boolean;
  canPublish: boolean;
}) {
  const { status, channel } = panel.channel;
  const ready = status.ok && Boolean(channel?.working);
  return (
    <section
      id="youtube"
      aria-labelledby="youtube-title"
      className="space-y-5 rounded-3xl border bg-card p-6"
    >
      <AutoRefresh active={panel.active} />
      <div>
        <h2 id="youtube-title" className="text-2xl font-bold">
          YouTube
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Videos are uploaded private. Releasing one is a separate decision by an administrator,
          recorded with their name. Everything shown here about a video is what YouTube itself
          reported.
        </p>
      </div>
      {status.ok && status.testServer && <TestServerBanner origin={status.testServer} />}
      {!ready && (
        <p role="note" className="rounded-2xl border border-dashed border-pink p-4 text-sm">
          {!status.ok
            ? `YouTube is not set up: ${status.reason} `
            : channel
              ? "Google no longer accepts the saved authorisation. "
              : "No YouTube channel is connected. "}
          <Link
            href={"/admin/youtube" as Route}
            className="text-primary underline underline-offset-4"
          >
            Open YouTube Studio
          </Link>
          {" to "}
          {status.ok ? "connect the channel" : "see what is needed"}. The MP4, captions and
          thumbnail above can always be downloaded and uploaded by hand.
        </p>
      )}
      {ready && channel && (
        <p className="text-sm">
          Channel: <strong>{channel.title}</strong>
        </p>
      )}

      <YouTubeNotices>
        {panel.videos.length > 0 && (
          <ul className="space-y-4">
            {panel.videos.map((v) => (
              <li
                key={v.id}
                className="space-y-3 rounded-2xl border p-4"
                aria-label={`YouTube video ${v.format}`}
              >
                <VideoFacts video={v} />
                <div className="flex flex-wrap gap-2">
                  {v.videoId && canUpload && ready && (
                    <YouTubeButton intent="check" videoId={v.id} label="Check on YouTube" />
                  )}
                  {v.interrupted && canUpload && (
                    <>
                      <YouTubeButton
                        intent="retry"
                        videoId={v.id}
                        label="Try the upload again"
                        variant="lime"
                      />
                      <YouTubeButton
                        intent="abandon"
                        videoId={v.id}
                        label="Abandon this upload"
                        variant="ghost"
                      />
                    </>
                  )}
                  {v.videoId &&
                    canPublish &&
                    ready &&
                    (v.privacy !== "PRIVATE" ||
                      v.publishAt ||
                      v.schedule?.status === "APPROVED") && (
                      <YouTubeButton
                        intent="make_private"
                        videoId={v.id}
                        label={
                          v.privacy !== "PRIVATE"
                            ? "Make private again"
                            : v.publishAt
                              ? "Cancel the schedule"
                              : "Withdraw the approval"
                        }
                        variant="destructive"
                      />
                    )}
                </div>
                {v.videoId &&
                  v.privacy === "PRIVATE" &&
                  !v.publishAt &&
                  v.uploadStatus === "UPLOADED" && (
                    <>
                      {v.publicationProblems.length > 0 ? (
                        <div
                          role="note"
                          className="rounded-2xl border border-dashed border-pink p-4 text-sm"
                        >
                          <p className="font-semibold">Before it can be released:</p>
                          <ul className="mt-1 list-disc pl-5">
                            {v.publicationProblems.map((p) => (
                              <li key={p}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      ) : canPublish && ready ? (
                        <PublishForm videoId={v.id} title={v.title} />
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Ready for an administrator to approve its release.
                        </p>
                      )}
                    </>
                  )}
              </li>
            ))}
          </ul>
        )}

        {panel.uploadable.map((u) => (
          <div key={u.renderId} className="space-y-3 rounded-2xl border p-4">
            <h3 className="text-lg font-bold">Upload the {u.format} render</h3>
            {u.problems.length > 0 && (
              <div role="note" className="rounded-2xl border border-dashed border-pink p-4 text-sm">
                <p className="font-semibold">Before uploading:</p>
                <ul className="mt-1 list-disc pl-5">
                  {u.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {u.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-sm text-muted-foreground">
                {u.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {u.description?.problems.map((p) => (
              <p key={p} className="text-sm text-destructive">
                {p}
              </p>
            ))}
            {canUpload ? (
              <UploadForm
                renderId={u.renderId}
                format={u.format}
                proposed={u.proposed}
                description={u.description?.text ?? null}
                enabled={ready && u.problems.length === 0}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Administrators upload to YouTube.</p>
            )}
          </div>
        ))}
        {panel.uploadable.length === 0 && panel.videos.length === 0 && (
          <p className="text-sm text-muted-foreground">Render the video first.</p>
        )}
      </YouTubeNotices>
    </section>
  );
}
