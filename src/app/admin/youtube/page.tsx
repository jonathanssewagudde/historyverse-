import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AccessDenied } from "@/components/admin/access-denied";
import { AutoRefresh } from "@/components/admin/project-forms";
import {
  ConnectChannelButton,
  DisconnectChannelButton,
  YouTubeNotices,
} from "@/components/admin/youtube-forms";
import { TestServerBanner, VideoFacts } from "@/components/admin/youtube-panel";
import { hasPermission } from "@/lib/auth/roles";
import { authorize } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getYouTubeOverview } from "@/server/youtube/view";

export const metadata: Metadata = { title: "YouTube Studio" };

/** What happened when Google redirected back, by code (never free text from the address). */
const RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "The channel is connected." },
  denied: {
    ok: false,
    text: "Google reported that access was not granted. Nothing was connected.",
  },
  forbidden: { ok: false, text: "Only Super Administrators connect the YouTube channel." },
  state: {
    ok: false,
    text: "That sign-in did not start in this browser, so it was ignored. Start again from here.",
  },
  expired: { ok: false, text: "The sign-in took too long. Start again." },
  no_refresh: {
    ok: false,
    text: "Google did not return long-term access. Remove HISTORYVERSE under “Third-party apps” in the Google account, then connect again.",
  },
  scopes: {
    ok: false,
    text: "Not every permission was granted. Uploading, captions and publishing each need one; connect again and allow them all.",
  },
  other_channel: {
    ok: false,
    text: "A different channel is already connected. Disconnect it before connecting another.",
  },
  failed: {
    ok: false,
    text: "Google could not complete the connection. Nothing was saved. Try again.",
  },
};

export default function YouTubePage({ searchParams }: PageProps<"/admin/youtube">) {
  return (
    <Suspense
      fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
    >
      <YouTube searchParams={searchParams} />
    </Suspense>
  );
}

async function YouTube({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await authorize("youtube:upload", "/admin/youtube");
  if (!auth.allowed) return <AccessDenied role={auth.user.role} />;
  const params = await searchParams;
  const result = typeof params.youtube === "string" ? RESULTS[params.youtube] : undefined;
  const overview = await getYouTubeOverview(getDb());
  const { status, channel, previous } = overview.channel;
  const canManage = hasPermission(auth.user.role, "integration:manage");

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <AutoRefresh active={overview.active} />
      <section className="rounded-3xl border bg-card p-6 sm:p-8">
        <p className="font-mono text-xs text-muted-foreground">ai studio · youtube</p>
        <h1 className="mt-2 text-4xl font-extrabold">YouTube Studio</h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Finished documentaries are uploaded to the official channel as private videos, with their
          captions, thumbnail, chapters and credits. An administrator then watches the private video
          and approves its release, now or at a set time. Nothing becomes public without that
          approval.
        </p>
        {result && (
          <p
            role={result.ok ? "status" : "alert"}
            className={`mt-4 rounded-2xl border p-3 text-sm ${result.ok ? "border-lime" : "border-destructive text-destructive"}`}
          >
            {result.text}
          </p>
        )}
      </section>

      {status.ok && status.testServer && <TestServerBanner origin={status.testServer} />}

      <section aria-labelledby="channel-title" className="space-y-4 rounded-3xl border bg-card p-6">
        <h2 id="channel-title" className="text-2xl font-bold">
          Channel
        </h2>
        <YouTubeNotices>
          {!status.ok ? (
            <div className="space-y-3 text-sm">
              <p>
                YouTube is not set up on this server:{" "}
                <span className="font-mono">{status.reason}</span>
              </p>
              <p>The owner of the channel needs to do this once, in their own Google account:</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Create a Google Cloud project and enable “YouTube Data API v3”.</li>
                <li>
                  Configure the OAuth consent screen. While it is in “Testing”, Google ends the
                  connection every 7 days; publish the app to keep it.
                </li>
                <li>
                  Create an OAuth client of type “Web application” with the redirect address{" "}
                  <span className="font-mono">https://your-site/api/youtube/oauth/callback</span>.
                </li>
                <li>
                  Set <span className="font-mono">YOUTUBE_OAUTH_CLIENT_ID</span>,{" "}
                  <span className="font-mono">YOUTUBE_OAUTH_CLIENT_SECRET</span> and{" "}
                  <span className="font-mono">YOUTUBE_OAUTH_REDIRECT_URI</span> on the server and
                  the worker, then come back here to connect.
                </li>
              </ol>
              <p className="text-muted-foreground">
                Until then, download the MP4, captions and thumbnail from a documentary&apos;s page
                and upload them by hand.
              </p>
            </div>
          ) : channel ? (
            <div className="space-y-3 text-sm">
              <p>
                <strong className="text-base">{channel.title}</strong>{" "}
                <span className="font-mono text-xs text-muted-foreground">{channel.channelId}</span>
              </p>
              <p className={channel.working ? "" : "text-destructive"}>
                {channel.working
                  ? `Connected${channel.connectedBy ? ` by ${channel.connectedBy}` : ""}. The name and id above are what YouTube reported for this account.`
                  : "Google no longer accepts the saved authorisation (it was revoked or it expired). Connect again to continue."}
              </p>
              {channel.url && (
                <a
                  href={channel.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline underline-offset-4"
                >
                  Open the channel on YouTube (new tab)
                </a>
              )}
              {canManage ? (
                <div className="flex flex-wrap gap-3">
                  {!channel.working && <ConnectChannelButton reconnect />}
                  <DisconnectChannelButton />
                </div>
              ) : (
                <p className="text-muted-foreground">
                  Super Administrators connect and disconnect the channel.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p>
                No channel is connected{previous ? ` (“${previous}” was disconnected)` : ""}.
                Connecting opens Google, where the channel&apos;s owner signs in and allows
                HISTORYVERSE to upload videos, add captions and change their visibility. The
                permission can be withdrawn at any time, here or in the Google account.
              </p>
              {canManage ? (
                <ConnectChannelButton />
              ) : (
                <p className="text-muted-foreground">Super Administrators connect the channel.</p>
              )}
            </div>
          )}
        </YouTubeNotices>
        {status.ok && (
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-2xl bg-muted p-4">
              <dt className="text-xs text-muted-foreground">Uploads in the last 24 hours</dt>
              <dd className="mt-1">
                {overview.uploadsLastDay} started here. Google&apos;s default allowance is 100
                uploads a day.
              </dd>
            </div>
            <div className="rounded-2xl bg-muted p-4">
              <dt className="text-xs text-muted-foreground">Other calls</dt>
              <dd className="mt-1">
                10,000 units a day by default. Captions cost 400 per video; a thumbnail, a playlist
                entry and a visibility change 50 each.
              </dd>
            </div>
            <div className="rounded-2xl bg-muted p-4">
              <dt className="text-xs text-muted-foreground">Upload settings</dt>
              <dd className="mt-1">
                Category {status.categoryId}
                {status.playlistId ? `, added to playlist ${status.playlistId}` : ", no playlist"}.
                Not made for kids.
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section aria-labelledby="videos-title" className="rounded-3xl border bg-card p-6">
        <h2 id="videos-title" className="text-2xl font-bold">
          Videos
        </h2>
        <ul className="mt-4 divide-y">
          {overview.videos.map((v) => (
            <li key={v.id} className="space-y-2 py-4">
              <VideoFacts video={v} />
              <Link
                href={`/admin/documentaries/${v.documentary.id}#youtube` as Route}
                className="text-sm text-primary underline underline-offset-4"
              >
                Manage on the documentary page: {v.documentary.title}
              </Link>
            </li>
          ))}
          {overview.videos.length === 0 && (
            <li className="py-3 text-sm text-muted-foreground">Nothing has been uploaded yet.</li>
          )}
        </ul>
      </section>

      <section aria-labelledby="ready-title" className="rounded-3xl border bg-card p-6">
        <h2 id="ready-title" className="text-2xl font-bold">
          Rendered and not uploaded
        </h2>
        <ul className="mt-4 divide-y">
          {overview.ready.map((d) => (
            <li key={d.id} className="py-3 text-sm">
              <Link
                href={`/admin/documentaries/${d.id}#youtube` as Route}
                className="font-semibold text-primary underline-offset-4 hover:underline"
              >
                {d.title}
              </Link>
            </li>
          ))}
          {overview.ready.length === 0 && (
            <li className="py-3 text-sm text-muted-foreground">No finished renders are waiting.</li>
          )}
        </ul>
      </section>
    </div>
  );
}
