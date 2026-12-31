import type { Metadata } from "next";

import { siteConfig } from "@/config/site";

/**
 * Metadata of an indexable public page. The canonical address has no query, so filtered views of
 * the timeline, map or quiz count as one page.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      siteName: siteConfig.name,
      type: "website",
      locale: "en_US",
      title,
      description,
      url: path,
      images: [shareImage],
    },
    twitter: { card: "summary_large_image", title, description, images: [shareImage] },
  };
}

/** Drawn by src/app/share.png/route.tsx: the site's name and tagline, no historical imagery. */
export const shareImage = {
  url: "/share.png",
  width: 1200,
  height: 630,
  alt: `${siteConfig.name}: ${siteConfig.tagline}`,
};
