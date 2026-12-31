import { ArrowUpRight, GitFork } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmptyState } from "@/components/home/empty-state";
import { getDb } from "@/server/db/client";
import { listFamilyTrees } from "@/server/history/evidence";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Family trees",
  description: "Rulers and their families, from links an editor has checked against a source.",
  path: "/family-trees",
});

export default function FamilyTreesPage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>🌳</span>
        who begat whom
      </p>
      <h1 className="text-4xl font-extrabold sm:text-6xl">Rulers and family trees</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted-foreground">
        Every reign and family link was checked by an editor against its source. Where the record
        has a gap, the tree has one too.
      </p>
      <div className="mt-10">
        <Suspense
          fallback={<div className="h-48 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
        >
          <Trees />
        </Suspense>
      </div>
    </div>
  );
}

async function Trees() {
  await connection();
  const trees = await listFamilyTrees(getDb());
  if (trees.length === 0) {
    return (
      <EmptyState icon={GitFork} title="No verified rulers yet">
        A state appears here once an editor has verified who ruled it.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {trees.map((t) => (
        <li key={t.slug}>
          <Link
            href={`/family-trees/${t.slug}` as Route}
            className="flex h-full flex-col gap-2 rounded-3xl border bg-card p-5 transition hover:-translate-y-1 hover:border-primary/60"
          >
            <span className="text-xl font-bold">{t.name}</span>
            <span className="text-sm text-muted-foreground">
              {t.offices.join(", ")} · {t.holders} verified
            </span>
            <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-semibold text-primary">
              See the family <ArrowUpRight className="size-4" aria-hidden />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
