import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { articlePath } from "@/lib/content/paths";

/** "The Internet" and "internet" are the same subject. */
const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/^the\s+/, "")
    .trim();

/**
 * Pages of the homepage's planned subjects that have been published since. An article counts for
 * a subject only if it is about it (title, main subject or another name of that subject), not if
 * it merely mentions it.
 */
export async function publishedTopicPaths(
  db: PrismaClient,
  names: readonly string[],
): Promise<Record<string, string>> {
  const articles = await db.article.findMany({
    where: { deletedAt: null, searchDocument: { isNot: null } },
    orderBy: { publishedAt: "desc" },
    select: {
      slug: true,
      title: true,
      template: true,
      primaryEntity: { select: { name: true, aliases: { select: { name: true } } } },
    },
  });
  const paths = new Map<string, string>();
  for (const a of articles) {
    const path = articlePath(a.template, a.slug);
    if (!path) continue;
    const known = [
      a.title,
      a.primaryEntity?.name,
      ...(a.primaryEntity?.aliases ?? []).map((x) => x.name),
    ];
    for (const name of known) if (name) paths.set(plain(name), path);
  }
  return Object.fromEntries(
    names.flatMap((name) => {
      const path = paths.get(plain(name));
      return path ? [[name, path]] : [];
    }),
  );
}
