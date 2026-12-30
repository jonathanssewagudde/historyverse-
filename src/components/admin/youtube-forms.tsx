"use client";

import { createContext, useActionState, useContext, useId, useState, type ReactNode } from "react";

import {
  connectYouTubeAction,
  disconnectYouTubeAction,
  youtubeAction,
  type YouTubeState,
} from "@/app/admin/youtube/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { keepValues } from "@/components/ui/keep-values";
import { TAGS_MAX, tagsLength, TITLE_MAX } from "@/lib/youtube/metadata";

const textareaClass =
  "w-full rounded-xl border border-input bg-transparent px-4 py-3 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";
const selectClass =
  "h-11 rounded-xl border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";

const Announce = createContext<(message: string | null) => void>(() => undefined);

/**
 * Confirmations for everything inside. Most decisions remove their own form or button from the
 * page (an uploaded render, a released video), so the confirmation is kept here instead.
 */
export function YouTubeNotices({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Announce.Provider value={setMessage}>
      <div role="status" className={message ? "rounded-2xl border border-lime p-3 text-sm" : ""}>
        {message}
      </div>
      {children}
    </Announce.Provider>
  );
}

/** A decision whose success is announced by YouTubeNotices; errors stay next to the form. */
function useDecision(action: (prev: YouTubeState, formData: FormData) => Promise<YouTubeState>) {
  const announce = useContext(Announce);
  return useActionState<YouTubeState, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    announce(result?.ok ? result.message : null);
    return result;
  }, null);
}

function Status({ state }: { state: YouTubeState }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="text-sm font-medium text-destructive">
      {state.message}
    </p>
  );
}

export function ConnectChannelButton({ reconnect = false }: { reconnect?: boolean }) {
  const [state, act, pending] = useActionState<YouTubeState>(connectYouTubeAction, null);
  return (
    <form action={act} className="space-y-2">
      <Button type="submit" variant="lime" disabled={pending}>
        {pending
          ? "Opening Google…"
          : reconnect
            ? "Connect again with Google"
            : "Connect with Google"}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function DisconnectChannelButton() {
  const [state, act, pending] = useDecision(disconnectYouTubeAction);
  return (
    <form action={act} className="space-y-2">
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Disconnecting…" : "Disconnect and revoke access"}
      </Button>
      <Status state={state} />
    </form>
  );
}

/** One decision about a video, as a button. */
export function YouTubeButton({
  intent,
  videoId,
  label,
  variant = "outline",
  ariaLabel,
}: {
  intent: "abandon" | "retry" | "check" | "make_private";
  videoId: string;
  label: string;
  variant?: "lime" | "outline" | "ghost" | "destructive";
  ariaLabel?: string;
}) {
  const [state, act, pending] = useDecision(youtubeAction);
  return (
    <form action={act} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="videoId" value={videoId} />
      <Button type="submit" size="sm" variant={variant} disabled={pending} aria-label={ariaLabel}>
        {label}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function UploadForm({
  renderId,
  format,
  proposed,
  description,
  enabled,
}: {
  renderId: string;
  format: string;
  proposed: { title: string; intro: string; tags: string[]; mustDisclose: boolean };
  /** The credits, chapters and notes that are added below the opening paragraph. */
  description: string | null;
  enabled: boolean;
}) {
  const id = useId();
  const [state, act, pending] = useDecision(youtubeAction);
  const [title, setTitle] = useState(proposed.title);
  const [tags, setTags] = useState(proposed.tags.join(", "));
  const tagCount = tagsLength(
    tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
  );
  return (
    <form onSubmit={keepValues(act)} className="space-y-3">
      <input type="hidden" name="intent" value="upload" />
      <input type="hidden" name="renderId" value={renderId} />
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-t`}>Title ({format})</Label>
        <Input
          id={`${id}-t`}
          name="title"
          value={title}
          maxLength={TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
          aria-describedby={`${id}-tc`}
          className="h-11"
        />
        <p id={`${id}-tc`} className="text-xs text-muted-foreground">
          {title.length} of {TITLE_MAX} characters
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-i`}>Opening paragraph of the description</Label>
        <textarea
          id={`${id}-i`}
          name="intro"
          rows={3}
          defaultValue={proposed.intro}
          className={textareaClass}
        />
      </div>
      {description && (
        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-sm">
            The full description, as proposed (chapters, credits and sources are added
            automatically)
          </summary>
          <pre className="mt-2 max-h-80 overflow-auto text-xs whitespace-pre-wrap" tabIndex={0}>
            {description}
          </pre>
        </details>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-g`}>Tags, separated by commas</Label>
        <Input
          id={`${id}-g`}
          name="tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          aria-describedby={`${id}-gc`}
          className="h-11"
        />
        <p
          id={`${id}-gc`}
          className={`text-xs ${tagCount > TAGS_MAX ? "text-destructive" : "text-muted-foreground"}`}
        >
          {tagCount} of {TAGS_MAX} characters, counted the way YouTube counts them
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="disclose"
          value="yes"
          defaultChecked={proposed.mustDisclose}
          disabled={proposed.mustDisclose}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span>
          Tell YouTube this video contains altered or synthetic content.
          {proposed.mustDisclose &&
            " Always on for this film, because it contains AI reconstructions."}
        </span>
      </label>
      <p className="text-sm">
        The video is uploaded <strong>private</strong>. Nobody else can see it until an
        administrator approves its release in a separate step.
      </p>
      <Button type="submit" variant="lime" disabled={pending || !enabled}>
        {pending ? "Queuing…" : "Upload privately to YouTube"}
      </Button>
      <Status state={state} />
    </form>
  );
}

export function PublishForm({ videoId, title }: { videoId: string; title: string }) {
  const id = useId();
  const [state, act, pending] = useDecision(youtubeAction);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [privacy, setPrivacy] = useState("PUBLIC");
  return (
    <form onSubmit={keepValues(act)} className="space-y-3 rounded-2xl border border-dashed p-4">
      <input type="hidden" name="intent" value="publish" />
      <input type="hidden" name="videoId" value={videoId} />
      <p className="text-sm font-semibold">Approve the release of “{title}”</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-p`}>Visibility</Label>
          <select
            id={`${id}-p`}
            name="privacy"
            value={privacy}
            onChange={(e) => {
              setPrivacy(e.target.value);
              if (e.target.value !== "PUBLIC") setTiming("now");
            }}
            className={selectClass}
          >
            <option value="PUBLIC">Public</option>
            <option value="UNLISTED">Unlisted (only people with the link)</option>
          </select>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">When</legend>
          <div className="flex flex-wrap gap-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="timing"
                value="now"
                checked={timing === "now"}
                onChange={() => setTiming("now")}
                className="accent-[var(--primary)]"
              />
              Now
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="timing"
                value="later"
                checked={timing === "later"}
                disabled={privacy !== "PUBLIC"}
                onChange={() => setTiming("later")}
                className="accent-[var(--primary)]"
              />
              At a set time
            </label>
          </div>
        </fieldset>
        {timing === "later" && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-w`}>Date and time (UTC)</Label>
            <Input id={`${id}-w`} name="when" type="datetime-local" className="h-11" />
          </div>
        )}
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirmed"
          value="yes"
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        I watched the private video on YouTube, checked its description and captions, and approve
        its release.
      </label>
      <Button type="submit" variant="lime" disabled={pending}>
        {pending
          ? "Approving…"
          : timing === "later"
            ? "Approve and schedule"
            : "Approve and publish"}
      </Button>
      <Status state={state} />
    </form>
  );
}
