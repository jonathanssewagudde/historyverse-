import { Library } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmptyState } from "@/components/home/empty-state";
import { getDb } from "@/server/db/client";
import { listPublicCollections } from "@/server/readers/library";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Collections",
  description: "Reading lists put together by HISTORYVERSE editors.",
  path: "/collections",
});

export default function CollectionsPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-extrabold sm:text-5xl">Collections</h1>
      <p className="mt-2 mb-8 max-w-2xl text-muted-foreground">
        Reading lists put together by our editors. You can make your own, private ones in{" "}
        <Link href="/bookmarks" className="text-primary underline underline-offset-4">
          your library
        </Link>
        .
      </p>
      <Suspense
        fallback={<div className="h-64 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Collections />
      </Suspense>
    </div>
  );
}

async function Collections() {
  await connection();
  const collections = await listPublicCollections(getDb());
  if (collections.length === 0) {
    return (
      <EmptyState icon={Library} title="No collections yet">
        Collections appear here once an editor has put published articles together and made the list
        public.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {collections.map((c) => (
        <li key={c.id} className="rounded-3xl border bg-card p-6">
          <h2 className="text-2xl font-bold">
            <Link href={`/collections/${c.id}`} className="underline-offset-4 hover:underline">
              {c.title}
            </Link>
          </h2>
          {c.description && <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>}
          <p className="mt-3 font-mono text-xs text-muted-foreground">
            {c.articles.length} {c.articles.length === 1 ? "article" : "articles"}
          </p>
        </li>
      ))}
    </ul>
  );
}
