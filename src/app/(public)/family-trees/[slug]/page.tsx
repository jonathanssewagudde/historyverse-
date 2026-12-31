import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { CertaintyNote, EvidenceList } from "@/components/history/evidence-list";
import { FamilyTreeChart } from "@/components/history/family-tree-chart";
import { pageMetadata } from "@/lib/seo/metadata";
import { getDb } from "@/server/db/client";
import { getFamilyTree } from "@/server/history/evidence";

const valid = (slug: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);

export async function generateMetadata({
  params,
}: PageProps<"/family-trees/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await connection();
  const tree = valid(slug) ? await getFamilyTree(getDb(), slug) : null;
  if (!tree) return { title: "Family tree", robots: { index: false } };
  return pageMetadata({
    title: `Rulers and families of ${tree.realm.name}`,
    description: `Rulers of ${tree.realm.name} and their relatives, each link checked against a cited source.`,
    path: `/family-trees/${slug}`,
  });
}

export default function FamilyTreePage({ params }: PageProps<"/family-trees/[slug]">) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Tree params={params} />
      </Suspense>
    </div>
  );
}

async function Tree({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const tree = valid(slug) ? await getFamilyTree(getDb(), slug) : null;
  if (!tree) notFound();
  const nameOf = (id: string) => tree.members.find((m) => m.id === id)!.name;

  return (
    <>
      <p className="text-sm">
        <Link href={"/family-trees" as Route} className="text-primary underline underline-offset-4">
          All family trees
        </Link>
      </p>
      <h1 className="mt-3 text-4xl font-extrabold sm:text-6xl">
        Rulers and families of {tree.realm.name}
      </h1>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {tree.realm.href && (
          <Link
            href={tree.realm.href as Route}
            className="text-primary underline underline-offset-4"
          >
            Read the article
          </Link>
        )}
        <Link
          href={`/timeline?about=${tree.realm.slug}` as Route}
          className="text-primary underline underline-offset-4"
        >
          See the timeline
        </Link>
      </p>

      {tree.offices.map((o) => (
        <section key={o.name} aria-label={o.name} className="mt-10">
          <h2 className="text-2xl font-extrabold">{o.name}</h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {o.holders.map((h, i) => (
              <li key={`${h.id}-${i}`} className="rounded-2xl border bg-card p-4">
                <p className="font-bold">
                  {h.ordinal !== null && (
                    <span className="font-mono text-sm text-primary">{h.ordinal}. </span>
                  )}
                  {h.href ? (
                    <Link href={h.href as Route} className="underline-offset-4 hover:underline">
                      {h.name}
                    </Link>
                  ) : (
                    h.name
                  )}
                </p>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  {h.when ?? "dates not verified"}
                  <CertaintyNote certainty={h.certainty} />
                </p>
                <EvidenceList sources={h.sources} />
              </li>
            ))}
          </ol>
          <p className="mt-2 text-sm text-muted-foreground">
            Only verified holders are listed; the full line of rulers is longer.
          </p>
        </section>
      ))}

      <section aria-labelledby="tree-title" className="mt-12">
        <h2 id="tree-title" className="text-2xl font-extrabold">
          Family tree
        </h2>
        <p className="mt-2 mb-4 max-w-3xl text-sm text-muted-foreground">
          Lime boxes held an office. Thick lines join spouses. Dashed lines are links that are
          probable, traditional or disputed rather than firmly documented. Separate groups have no
          verified link between them.
          {tree.livingHidden > 0 &&
            ` ${tree.livingHidden} ${tree.livingHidden === 1 ? "relative who may be living is" : "relatives who may be living are"} not shown.`}
        </p>
        <FamilyTreeChart tree={tree} />
        {tree.layout.contradictions.length > 0 && (
          <p role="note" className="mt-3 text-sm">
            {tree.layout.contradictions.length} recorded link(s) contradict others and are not
            drawn.
          </p>
        )}
      </section>

      {tree.links.length > 0 && (
        <section aria-labelledby="links-title" className="mt-12">
          <h2 id="links-title" className="text-2xl font-extrabold">
            The same links in words
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {tree.links.map((l) => (
              <li
                key={`${l.from}-${l.type}-${l.to}`}
                className="rounded-2xl border bg-card p-4 text-sm"
              >
                <p className="flex flex-wrap items-center gap-2">
                  <span>
                    <strong>{nameOf(l.from)}</strong>{" "}
                    {l.type === "PARENT_OF" ? "parent of" : "married to"}{" "}
                    <strong>{nameOf(l.to)}</strong>
                  </span>
                  <CertaintyNote certainty={l.certainty} />
                </p>
                <EvidenceList sources={l.sources} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
