"use client";

import { Play } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";

/**
 * The article's documentary. Nothing is loaded from YouTube until the reader presses play, and
 * then from YouTube's privacy-enhanced address (youtube-nocookie.com).
 */
export function DocumentaryEmbed({
  videoId,
  title,
  disclosed,
  playable,
}: {
  videoId: string;
  title: string;
  /** YouTube shows its altered-content notice on this video. */
  disclosed: boolean;
  /** False for videos on the automated tests' stand-in server, which YouTube cannot play. */
  playable: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="max-w-4xl space-y-3">
      <div className="aspect-video overflow-hidden rounded-3xl border bg-black">
        {playing && playable ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="size-full"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            disabled={!playable}
            className="group flex size-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_30%_20%,oklch(0.35_0.15_300),oklch(0.14_0.03_280))] p-6 text-center text-white outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
          >
            <span className="flex size-16 items-center justify-center rounded-full bg-lime text-lime-foreground transition-transform group-hover:scale-110 motion-reduce:transition-none">
              <Play className="size-7 translate-x-0.5" aria-hidden />
            </span>
            <span className="text-lg font-bold text-balance">{title}</span>
            <span className="text-sm text-white/80">
              {playable
                ? "Plays from YouTube. Pressing play contacts YouTube."
                : "Test video: not on YouTube."}
            </span>
          </button>
        )}
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {disclosed && <Badge variant="reconstruction">AI reconstruction</Badge>}
        {disclosed
          ? "This film contains AI-made reconstructions, labelled on screen. They are illustrations, not historical evidence."
          : "Sources and image credits are listed in the video's description and on this page."}
        {playable && (
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
            target="_blank"
            rel="noreferrer"
            className="text-primary underline underline-offset-4"
          >
            Open on YouTube (new tab)
          </a>
        )}
      </p>
    </div>
  );
}
