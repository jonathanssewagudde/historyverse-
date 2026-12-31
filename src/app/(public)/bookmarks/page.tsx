import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  LibraryButton,
  LibraryNotices,
  NewCollectionForm,
} from "@/components/library/library-forms";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getLibrary, type SavedArticle } from "@/server/readers/library";

export const metadata: Metadata = { title: "Your library", robots: { index: false } };

export default function LibraryPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-extrabold sm:text-5xl">Your library</h1>
      <p className="mt-2 mb-8 text-muted-foreground">Only you can see this page.</p>
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Library />
      </Suspense>
    </div>
  );
}

const card = "rounded-3xl border bg-card p-5 sm:p-6";

function ArticleLink({ article }: { article: SavedArticle }) {
  return (
    <div className="min-w-0">
      <Link
        href={article.path as Route}
        className="font-semibold text-primary underline-offset-4 hover:underline"
      >
        {article.title}
      </Link>
      {article.readingMinutes && (
        <span className="ml-2 text-xs text-muted-foreground">{article.readingMinutes} min</span>
      )}
    </div>
  );
}

async function Library() {
  const user = await requireUser("/bookmarks");
  const { bookmarks, history, keepHistory, collections, topics } = await getLibrary(getDb(), user);
  return (
    <LibraryNotices>
      <div className="space-y-6">
        <section aria-labelledby="saved-title" className={card}>
          <h2 id="saved-title" className="text-2xl font-bold">
            Bookmarks
          </h2>
          {bookmarks.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Nothing saved yet. Use “Save” at the top of an article.
            </p>
          ) : (
            <ul className="mt-3 divide-y">
              {bookmarks.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                  <ArticleLink article={a} />
                  <LibraryButton
                    variant="ghost"
                    fields={{ intent: "bookmark", articleId: a.id, on: "0" }}
                    label={`Remove ${a.title}`}
                  >
                    Remove
                  </LibraryButton>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="collections-title" className={card}>
          <h2 id="collections-title" className="text-2xl font-bold">
            Collections
          </h2>
          {collections.length > 0 && (
            <ul className="mt-3 divide-y">
              {collections.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <Link
                    href={`/collections/${c.id}`}
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    {c.title}
                  </Link>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {c.articles.length} {c.articles.length === 1 ? "article" : "articles"}
                    {c.isPublic && " · public"}
                  </span>
                  <LibraryButton
                    variant="ghost"
                    fields={{ intent: "delete-collection", collectionId: c.id }}
                    label={`Delete ${c.title}`}
                    confirm={`Delete the collection “${c.title}”? The articles are not affected.`}
                  >
                    Delete
                  </LibraryButton>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4">
            <NewCollectionForm />
          </div>
        </section>

        <section aria-labelledby="topics-title" className={card}>
          <h2 id="topics-title" className="text-2xl font-bold">
            Topics you follow
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            New articles in these topics appear in{" "}
            <Link href="/notifications" className="text-primary underline underline-offset-4">
              Notifications
            </Link>
            . No email is sent.
          </p>
          {topics.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              The editors have not set up any topics yet.
            </p>
          ) : (
            <ul className="mt-4 flex flex-wrap gap-2">
              {topics.map((t) => (
                <li key={t.id}>
                  <LibraryButton
                    fields={{ intent: "follow", categoryId: t.id, on: t.followed ? "0" : "1" }}
                    variant={t.followed ? "default" : "outline"}
                    pressed={t.followed}
                    label={`Follow ${t.name}`}
                  >
                    {t.name}
                  </LibraryButton>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="history-title" className={card}>
          <h2 id="history-title" className="text-2xl font-bold">
            Reading history
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {keepHistory
              ? "On. The articles you open and how far you read are kept until you clear them."
              : "Off. Nothing about what you read is kept in your account."}
          </p>
          {history.length > 0 && (
            <ul className="mt-3 divide-y">
              {history.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                  <ArticleLink article={a} />
                  <span className="shrink-0 text-xs text-muted-foreground">{a.progress}% read</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <LibraryButton
              fields={{ intent: "history", on: keepHistory ? "0" : "1" }}
              confirm={
                keepHistory && history.length > 0
                  ? "Turn reading history off and delete what was kept?"
                  : undefined
              }
            >
              {keepHistory ? "Turn off and delete" : "Turn on reading history"}
            </LibraryButton>
            {history.length > 0 && (
              <LibraryButton fields={{ intent: "clear-history" }} variant="ghost">
                Clear history
              </LibraryButton>
            )}
          </div>
        </section>
      </div>
    </LibraryNotices>
  );
}
