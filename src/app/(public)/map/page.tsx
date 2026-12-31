import { MapPinned } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { HistoryMap } from "@/components/history/history-map";
import { EmptyState } from "@/components/home/empty-state";
import { getDb } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { getMap } from "@/server/history/evidence";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Historical map",
  description: "Places, states and events, by year, each position checked against a cited source.",
  path: "/map",
});

export default function MapPage({ searchParams }: PageProps<"/map">) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>🗺️</span>
        where it happened
      </p>
      <h1 className="text-4xl font-extrabold sm:text-6xl">Historical map</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted-foreground">
        Pick a year and see what was there. Every position and date was checked by an editor against
        its source.
      </p>
      <div className="mt-8">
        <Suspense
          fallback={
            <div className="h-[60vh] animate-pulse rounded-3xl bg-muted" aria-busy="true" />
          }
        >
          <MapSection searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function MapSection({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { focus } = await searchParams;
  const { places, borders } = await getMap(getDb());
  if (places.length + borders.length === 0) {
    return (
      <EmptyState icon={MapPinned} title="No verified places yet">
        Places, states and events appear here once an editor has checked their position against a
        source.
      </EmptyState>
    );
  }
  const known = [...places, ...borders].some((i) => i.id === focus);
  return (
    <HistoryMap
      places={places}
      borders={borders}
      focus={known ? (focus as string) : null}
      styleUrl={getServerEnv().env.MAP_STYLE_URL ?? null}
    />
  );
}
