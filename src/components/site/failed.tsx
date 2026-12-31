"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";

/** Shown in place of a page that failed. The number matches a line in the server's log. */
export function Failed({
  error,
  retry,
  home,
}: {
  error: unknown;
  retry: () => void;
  home: { href: "/" | "/admin"; label: string };
}) {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    <div
      role="alert"
      className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center gap-4 px-4 py-24"
    >
      <p className="text-gradient font-display text-8xl leading-none font-extrabold tracking-tighter">
        oops
      </p>
      <h1 className="text-4xl font-extrabold">This page did not load</h1>
      <p className="text-muted-foreground">
        Something went wrong on our side. Trying again often helps.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="lime" size="lg" onClick={() => retry()}>
          Try again
        </Button>
        <Button variant="outline" size="lg" asChild>
          <Link href={home.href}>{home.label}</Link>
        </Button>
      </div>
      {typeof digest === "string" && (
        <p className="font-mono text-xs text-muted-foreground">Error number: {digest}</p>
      )}
    </div>
  );
}
