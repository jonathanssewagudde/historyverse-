import { siteConfig } from "@/config/site";

/** Structured data for search engines. It states only what the page itself shows. */
export type JsonLd = Record<string, unknown>;

const absolute = (path: string) => new URL(path, siteConfig.url).toString();

const publisher = { "@type": "Organization", name: siteConfig.name, url: absolute("/") };

export const websiteJsonLd = (): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: siteConfig.name,
  description: siteConfig.description,
  url: absolute("/"),
  inLanguage: "en",
  publisher,
});

export interface ArticleFacts {
  path: string;
  title: string;
  summary: string | null;
  publishedAt: string | null;
  updatedAt: string;
  subject: { name: string; wikidataId: string | null };
  hero: { src: string } | null;
  references: { title: string; url: string | null }[];
}

export function articleJsonLd(article: ArticleFacts, section: { title: string; path: string }) {
  const seen = new Set<string>();
  const citation = article.references.flatMap((r) => {
    if (seen.has(r.title)) return [];
    seen.add(r.title);
    return [{ "@type": "CreativeWork", name: r.title, ...(r.url ? { url: r.url } : {}) }];
  });
  const crumb = (position: number, name: string, path: string) => ({
    "@type": "ListItem",
    position,
    name,
    item: absolute(path),
  });
  return [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: article.title,
      ...(article.summary ? { description: article.summary } : {}),
      ...(article.hero ? { image: [absolute(article.hero.src)] } : {}),
      ...(article.publishedAt ? { datePublished: article.publishedAt } : {}),
      dateModified: article.updatedAt,
      inLanguage: "en",
      mainEntityOfPage: absolute(article.path),
      // No personal byline is shown on the page, so none is claimed here.
      author: publisher,
      publisher,
      about: {
        "@type": "Thing",
        name: article.subject.name,
        ...(article.subject.wikidataId
          ? { sameAs: `https://www.wikidata.org/wiki/${article.subject.wikidataId}` }
          : {}),
      },
      citation,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        crumb(1, siteConfig.name, "/"),
        crumb(2, section.title, section.path),
        crumb(3, article.title, article.path),
      ],
    },
  ] as JsonLd[];
}

export function videoJsonLd(video: {
  videoId: string;
  title: string;
  publishedAt: Date | null;
}): JsonLd | null {
  if (!video.publishedAt) return null;
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description: `${video.title}. A documentary by ${siteConfig.name}, made from the sourced article on this page.`,
    thumbnailUrl: [`https://i.ytimg.com/vi/${encodeURIComponent(video.videoId)}/hqdefault.jpg`],
    uploadDate: video.publishedAt.toISOString(),
    embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}`,
    publisher,
  };
}

/** JSON that is safe inside a <script> element, whatever a title contains. */
export const serializeJsonLd = (data: JsonLd | JsonLd[]) =>
  JSON.stringify(data).replace(/</g, "\\u003c");
