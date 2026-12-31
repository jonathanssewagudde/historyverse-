import { Newspaper } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmptyState } from "@/components/home/empty-state";
import { sectionTemplates } from "@/lib/content/paths";
import { getDb } from "@/server/db/client";
import { listPublishedArticles } from "@/server/content/article-view";

/** The newest published articles, read on every request so a takedown shows at once. */
export function LatestStories({ limit }: { limit: number }) {
  return (
    <Suspense
      fallback={<div className="h-48 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
    >
      <List limit={limit} />
    </Suspense>
  );
}

async function List({ limit }: { limit: number }) {
  await connection();
  const articles = (
    await listPublishedArticles(getDb(), Object.values(sectionTemplates).flat())
  ).slice(0, limit);
  if (articles.length === 0) {
    return (
      <EmptyState icon={Newspaper} level="h3" title="Nothing published yet">
        Stories appear here once they have been sourced, checked in research review and approved by
        an editor.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {articles.map((a) => (
        <li key={a.path}>
          <Link
            href={a.path as Route}
            className="flex h-full flex-col gap-3 rounded-3xl border bg-card p-5 transition duration-300 hover:-translate-y-1 hover:border-primary/60"
          >
            <span className="text-xl leading-snug font-bold">{a.title}</span>
            {a.summary && (
              <span className="line-clamp-3 text-sm text-muted-foreground">{a.summary}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
