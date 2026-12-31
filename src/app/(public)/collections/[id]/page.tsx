import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { LibraryButton, LibraryNotices } from "@/components/library/library-forms";
import { hasPermission } from "@/lib/auth/roles";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getCollection } from "@/server/readers/library";

// The title is on the page itself: a private collection's name must not depend on who asks here.
export const metadata: Metadata = { title: "Collection", robots: { index: false } };

export default function CollectionPage({ params }: PageProps<"/collections/[id]">) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Suspense
        fallback={<div className="h-64 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Collection params={params} />
      </Suspense>
    </div>
  );
}

async function Collection({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  const collection = await getCollection(getDb(), user?.id ?? null, id);
  if (!collection) notFound();
  const { own, isPublic, articles } = collection;
  const canPublish = user !== null && hasPermission(user.role, "article:publish");
  return (
    <LibraryNotices>
      <Link
        href={own ? "/bookmarks" : "/collections"}
        className="text-sm text-primary underline-offset-4 hover:underline"
      >
        {own ? "← Your library" : "← Collections"}
      </Link>
      <h1 className="mt-3 text-4xl font-extrabold break-words sm:text-5xl">{collection.title}</h1>
      {collection.description && (
        <p className="mt-2 text-muted-foreground">{collection.description}</p>
      )}
      {own && (
        <p className="mt-3 inline-block rounded-full border px-3 py-1 font-mono text-xs">
          {isPublic ? "public: everyone can see it" : "private: only you can see it"}
        </p>
      )}
      {articles.length === 0 ? (
        <p className="mt-8 rounded-3xl border border-dashed p-6 text-sm text-muted-foreground">
          No articles in here yet. Add one with “Add to collection” at the top of an article.
        </p>
      ) : (
        <ol className="mt-8 space-y-3">
          {articles.map((a) => (
            <li key={a.id} className="rounded-3xl border bg-card p-5">
              <h2 className="text-xl font-bold">
                <Link
                  href={a.path as Route}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {a.title}
                </Link>
              </h2>
              {a.summary && <p className="mt-1 text-sm text-muted-foreground">{a.summary}</p>}
              {own && (
                <div className="mt-3">
                  <LibraryButton
                    variant="ghost"
                    fields={{ intent: "collect", collectionId: id, articleId: a.id, on: "0" }}
                    label={`Take ${a.title} out`}
                  >
                    Take out
                  </LibraryButton>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {own && (isPublic || (canPublish && articles.length > 0)) && (
        <div className="mt-8 border-t pt-6">
          <LibraryButton
            fields={{ intent: "publish-collection", collectionId: id, on: isPublic ? "0" : "1" }}
            confirm={
              isPublic ? undefined : "Show this collection, with its name, to every visitor?"
            }
          >
            {isPublic ? "Make private" : "Make public"}
          </LibraryButton>
        </div>
      )}
    </LibraryNotices>
  );
}
