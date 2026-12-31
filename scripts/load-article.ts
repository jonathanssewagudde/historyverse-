/**
 * Load an article data file into the database as a DRAFT.
 *
 *   pnpm article:load data/articles/buganda-kingdom.json
 *   pnpm article:load data/articles/buganda-kingdom.json --media
 *
 * With --media, the Wikimedia Commons pictures it names are recorded first, with their licences,
 * so that they are attached to the draft. An editor still approves each one. Follow with
 * pnpm media:fetch to download the image files.
 */
import "./_env";

import { readFileSync } from "node:fs";

import { ArticleLoadError, loadArticle, parseArticleFile } from "@/server/content/load-article";
import { importCommonsFiles } from "@/server/content/media-files";
import { getDb } from "@/server/db/client";
import { createWikimediaSources } from "@/server/sources";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Usage: pnpm article:load <file.json> [--media]");
  const db = getDb();
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (args.includes("--media")) {
    const refs = parseArticleFile(raw).media.flatMap((m) => m.sourceRef ?? []);
    const { added, missing } = await importCommonsFiles(
      { db, commons: createWikimediaSources().commons },
      refs,
    );
    for (const ref of added) console.warn(`recorded ${ref}`);
    for (const ref of missing) console.warn(`warning: Commons has no record of ${ref}`);
  }
  const report = await loadArticle(db, raw);
  const { warnings, ...summary } = report;
  console.warn(JSON.stringify(summary, null, 2));
  for (const w of warnings) console.warn(`warning: ${w}`);
  await db.$disconnect();
}

main().catch((error) => {
  console.error(
    error instanceof ArticleLoadError || error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
