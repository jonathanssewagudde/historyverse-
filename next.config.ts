import type { NextConfig } from "next";

import { securityHeaders } from "./src/config/security-headers";

const headers = securityHeaders({
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  development: process.env.NODE_ENV === "development",
  mapStyleUrl: process.env.MAP_STYLE_URL,
  mapSources: process.env.MAP_SOURCES,
});

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  typedRoutes: true,
  experimental: {
    // Studio image uploads are capped at 10 MB (checked again in the upload action).
    serverActions: { bodySizeLimit: "11mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
