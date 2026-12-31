"use client";

import { Bell, BellRing, Bookmark, BookmarkCheck, FolderPlus } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";

import { articleLibraryAction } from "@/app/(public)/bookmarks/actions";
import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Reader =
  | { signedIn: false }
  | {
      signedIn: true;
      saved: boolean;
      keepHistory: boolean;
      collections: { id: string; title: string; included: boolean }[];
      topics: { id: string; name: string; followed: boolean }[];
    };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/**
 * Save, collect and follow. The article page is the same static page for everyone, so the
 * reader's own state is fetched afterwards. Every change is checked again on the server.
 */
export function ArticleActions({ articleId }: { articleId: string }) {
  const [reader, setReader] = useState<Reader | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/me/article?id=${encodeURIComponent(articleId)}`, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(setReader)
      .catch(() => {});
    return () => abort.abort();
  }, [articleId]);

  const keepHistory = reader?.signedIn === true && reader.keepHistory;
  useEffect(() => {
    if (!keepHistory) return;
    let sent = -1;
    // Quarter steps are enough to say "50% read", and cost four small requests at most.
    const report = () => {
      const prose = document.querySelector("#article .article-prose");
      if (!prose) return;
      const box = prose.getBoundingClientRect();
      const read = (window.innerHeight - box.top) / box.height;
      const step = Math.max(0, Math.min(4, Math.floor(read * 4))) * 25;
      if (step <= sent) return;
      sent = step;
      fetch("/api/me/progress", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleId, progress: step }),
      }).catch(() => {});
    };
    report();
    window.addEventListener("scroll", report, { passive: true });
    return () => window.removeEventListener("scroll", report);
  }, [keepHistory, articleId]);

  if (!reader) return null; // also while prerendering: below this line there is a browser
  if (!reader.signedIn) {
    return (
      <Button variant="outline" size="sm" asChild>
        <Link href={`/sign-in?next=${encodeURIComponent(window.location.pathname)}` as Route}>
          <Bookmark aria-hidden /> <T>Save</T>
        </Link>
      </Button>
    );
  }

  const change = (fields: Record<string, string>, next: Reader) =>
    startTransition(async () => {
      const result = await articleLibraryAction(form(fields)).catch(() => ({
        ok: false,
        message: "Something went wrong. Nothing was changed.",
      }));
      setMessage(result);
      if (result?.ok) setReader(next);
    });

  return (
    <>
      <Button
        variant={reader.saved ? "default" : "outline"}
        size="sm"
        aria-pressed={reader.saved}
        disabled={pending}
        onClick={() =>
          change(
            { intent: "bookmark", articleId, on: reader.saved ? "0" : "1" },
            { ...reader, saved: !reader.saved },
          )
        }
      >
        {reader.saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}
        <T>{reader.saved ? "Saved" : "Save"}</T>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" disabled={pending}>
            <FolderPlus aria-hidden /> <T>Add to collection</T>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {reader.collections.map((c) => (
            <DropdownMenuCheckboxItem
              key={c.id}
              checked={c.included}
              onCheckedChange={(included) =>
                change(
                  { intent: "collect", collectionId: c.id, articleId, on: included ? "1" : "0" },
                  {
                    ...reader,
                    collections: reader.collections.map((x) =>
                      x.id === c.id ? { ...x, included } : x,
                    ),
                  },
                )
              }
            >
              {c.title}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuItem asChild>
            <Link href="/bookmarks">
              <FolderPlus aria-hidden /> Make a collection
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {reader.topics.map((topic) => (
        <Button
          key={topic.id}
          variant={topic.followed ? "default" : "outline"}
          size="sm"
          aria-pressed={topic.followed}
          disabled={pending}
          onClick={() =>
            change(
              { intent: "follow", categoryId: topic.id, on: topic.followed ? "0" : "1" },
              {
                ...reader,
                topics: reader.topics.map((x) =>
                  x.id === topic.id ? { ...x, followed: !x.followed } : x,
                ),
              },
            )
          }
        >
          {topic.followed ? <BellRing aria-hidden /> : <Bell aria-hidden />}
          <T>{topic.followed ? "Following" : "Follow"}</T> {topic.name}
        </Button>
      ))}
      <span
        role="status"
        className={
          message?.message
            ? `basis-full text-xs ${message.ok ? "text-muted-foreground" : "text-destructive"}`
            : "sr-only"
        }
      >
        {message?.message}
      </span>
    </>
  );
}
