"use client";

import { createContext, use, useActionState, type ReactNode } from "react";

import { libraryAction } from "@/app/(public)/bookmarks/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { keepValues } from "@/components/ui/keep-values";
import { Label } from "@/components/ui/label";
import type { LibraryState } from "@/server/readers/action";

const LibraryContext = createContext<{ send: (f: FormData) => void; pending: boolean } | null>(
  null,
);

/** One place for results, because the form that was used often disappears with the change. */
export function LibraryNotices({ children }: { children: ReactNode }) {
  const [state, send, pending] = useActionState<LibraryState, FormData>(libraryAction, null);
  return (
    <LibraryContext value={{ send, pending }}>
      <p
        role="status"
        className={
          state?.message
            ? `mb-6 rounded-2xl px-4 py-3 text-sm font-semibold ${state.ok ? "bg-lime text-lime-foreground" : "border border-destructive/60 text-destructive"}`
            : "sr-only"
        }
      >
        {state?.message}
      </p>
      {children}
    </LibraryContext>
  );
}

function useLibrary() {
  const context = use(LibraryContext);
  if (!context) throw new Error("LibraryNotices is missing");
  return context;
}

/** A single button that changes one thing. `label` says exactly what it acts on. */
export function LibraryButton({
  fields,
  label,
  children,
  variant = "outline",
  confirm,
  pressed,
}: {
  fields: Record<string, string>;
  label?: string;
  children: ReactNode;
  variant?: "outline" | "ghost" | "default";
  confirm?: string;
  pressed?: boolean;
}) {
  const { send, pending } = useLibrary();
  return (
    <form
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) return e.preventDefault();
        keepValues(send)(e);
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button
        type="submit"
        size="sm"
        variant={variant}
        disabled={pending}
        aria-label={label}
        aria-pressed={pressed}
      >
        {children}
      </Button>
    </form>
  );
}

export function NewCollectionForm() {
  const { send, pending } = useLibrary();
  return (
    <details className="rounded-3xl border p-5">
      <summary className="cursor-pointer font-semibold">New collection</summary>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          keepValues(send)(e);
          e.currentTarget.reset();
        }}
      >
        <input type="hidden" name="intent" value="create-collection" />
        <div className="space-y-1.5">
          <Label htmlFor="collection-title">Name</Label>
          <Input id="collection-title" name="title" required minLength={2} maxLength={80} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="collection-description">Description (optional)</Label>
          <Input id="collection-description" name="description" maxLength={500} />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          Create collection
        </Button>
      </form>
    </details>
  );
}
