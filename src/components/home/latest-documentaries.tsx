import { ArrowUpRight, Film } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmptyState } from "@/components/home/empty-state";
import { Badge } from "@/components/ui/badge";
import { getDb } from "@/server/db/client";
import { listPublishedVideos } from "@/server/youtube/videos";

/**
 * Released documentaries: public on YouTube, confirmed by YouTube, released through a recorded
 * approval, and belonging to a published article. Each card opens its article, where it plays.
 */
export function LatestDocumentaries({
  limit,
  empty,
  level,
}: {
  limit: number;
  empty: string;
  level?: "h2" | "h3";
}) {
  return (
    <Suspense
      fallback={<div className="h-48 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
    >
      <List limit={limit} empty={empty} level={level} />
    </Suspense>
  );
}

async function List({
  limit,
  empty,
  level,
}: {
  limit: number;
  empty: string;
  level?: "h2" | "h3";
}) {
  await connection();
  const videos = await listPublishedVideos(getDb(), limit);
  if (videos.length === 0) {
    return (
      <EmptyState level={level} icon={Film} title="No documentaries published yet">
        {empty}
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {videos.map((v) => (
        <li key={v.videoId}>
          <Link
            href={`${v.article.path}#documentary-title` as Route}
            className="group flex h-full flex-col gap-3 rounded-3xl border bg-card p-5 transition duration-300 hover:-translate-y-1 hover:border-primary/60"
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-lime text-lime-foreground">
              <Film className="size-5" aria-hidden />
            </span>
            <span className="text-xl leading-snug font-bold">{v.title}</span>
            {v.article.summary && (
              <span className="line-clamp-3 text-sm text-muted-foreground">
                {v.article.summary}
              </span>
            )}
            <span className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-sm">
              {v.minutes !== null && <span className="font-mono text-xs">{v.minutes} min</span>}
              {v.containsAiReconstruction && (
                <Badge variant="reconstruction">AI reconstruction</Badge>
              )}
              <span className="inline-flex items-center gap-1 font-semibold text-primary">
                Watch with the article <ArrowUpRight className="size-4" aria-hidden />
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
