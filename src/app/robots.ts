import type { MetadataRoute } from "next";

import { siteConfig } from "@/config/site";

/** Only a site with a public https address invites search engines; test and local copies do not. */
export default function robots(): MetadataRoute.Robots {
  if (!siteConfig.url.startsWith("https://")) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/"] },
    sitemap: new URL("/sitemap.xml", siteConfig.url).toString(),
  };
}
