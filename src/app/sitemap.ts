import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { siteConfig } from "@/config/site";
import { publicSections, sectionTemplates } from "@/lib/content/paths";
import { getPublishedArticles } from "@/server/content/public";
import { getDb } from "@/server/db/client";
import { listFamilyTrees } from "@/server/history/evidence";

const ALWAYS = [
  "/",
  "/explore",
  "/timeline",
  "/map",
  "/today-in-history",
  "/ask-history",
  "/quiz",
  "/documentaries",
  "/collections",
  "/family-trees",
  "/about",
  "/privacy",
];

/** Published articles and the sections that have any. Drafts and reader pages never appear. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const url = (path: string) => new URL(path, siteConfig.url).toString();
  const [articles, trees] = await Promise.all([
    getPublishedArticles(Object.values(sectionTemplates).flat()),
    listFamilyTrees(getDb()),
  ]);
  const sections = publicSections.filter((s) => articles.some((a) => a.path.startsWith(`/${s}/`)));
  if (articles.some((a) => a.template === "MONARCH")) sections.push("monarchs" as never);
  if (articles.some((a) => a.template === "PRESIDENT")) sections.push("presidents" as never);
  return [
    ...ALWAYS.map((path) => ({ url: url(path) })),
    ...sections.map((s) => ({ url: url(`/${s}`) })),
    ...articles.map((a) => ({
      url: url(a.path),
      lastModified: a.updatedAt,
      ...(a.hero ? { images: [url(a.hero.src)] } : {}),
    })),
    ...trees.map((t) => ({ url: url(`/family-trees/${t.slug}`) })),
  ];
}
