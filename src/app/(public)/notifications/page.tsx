import { Bell } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { markReadAction } from "@/app/(public)/bookmarks/actions";
import { EmptyState } from "@/components/home/empty-state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listNotifications } from "@/server/readers/notifications";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

export default function NotificationsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="mb-8 text-4xl font-extrabold sm:text-5xl">Notifications</h1>
      <Suspense
        fallback={<div className="h-64 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Messages />
      </Suspense>
    </div>
  );
}

async function Messages() {
  const user = await requireUser("/notifications");
  const messages = await listNotifications(getDb(), user.id);
  if (messages.length === 0) {
    return (
      <EmptyState icon={Bell} title="No notifications">
        You are told here when a new article appears in a topic you follow, and when editors decide
        on an error you reported.
      </EmptyState>
    );
  }
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
  return (
    <>
      {messages.some((m) => m.unread) && (
        <form action={markReadAction} className="mb-4">
          <Button type="submit" variant="outline" size="sm">
            Mark all as read
          </Button>
        </form>
      )}
      <ul className="space-y-3">
        {messages.map((m) => (
          <li
            key={m.id}
            className={cn("rounded-3xl border bg-card p-5", m.unread && "border-primary")}
          >
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {date.format(new Date(m.createdAt))}
              {m.unread && (
                <span className="rounded-full bg-lime px-2 py-0.5 font-mono font-medium text-lime-foreground">
                  new
                </span>
              )}
            </p>
            <p className="mt-1 font-semibold">
              {m.href ? (
                <Link
                  href={m.href as Route}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {m.title}
                </Link>
              ) : (
                m.title
              )}
            </p>
            {m.body && <p className="mt-1 text-sm">{m.body}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
