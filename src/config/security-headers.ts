/**
 * Security headers sent with every response. Read by next.config.ts, so values are fixed when the
 * site is built.
 *
 * Scripts: only files from this site may load. Inline scripts have to stay allowed, because Next.js
 * writes page data into inline scripts and most pages are prerendered, so they cannot carry a
 * per-request nonce (see "Partial Prerendering is incompatible with nonce-based CSP" in the Next.js
 * guide). Everything readers or editors type is escaped by React; no page inserts raw HTML.
 */
export interface CspOptions {
  siteUrl: string;
  development: boolean;
  /** Optional map style address (MAP_STYLE_URL). */
  mapStyleUrl?: string;
  /** Other origins that style loads tiles, fonts and icons from (MAP_SOURCES, space-separated). */
  mapSources?: string;
}

/** Origins only: anything that is not a plain http(s) address is ignored. */
function origins(value: string | undefined): string[] {
  return (value ?? "").split(/[\s,]+/).flatMap((v) => {
    try {
      const url = new URL(v);
      return url.protocol === "https:" || url.protocol === "http:" ? [url.origin] : [];
    } catch {
      return [];
    }
  });
}

export function contentSecurityPolicy(options: CspOptions): string {
  const map = [...new Set([...origins(options.mapStyleUrl), ...origins(options.mapSources)])];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(options.development ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...map],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...map, ...(options.development ? ["ws:"] : [])],
    "media-src": ["'self'", "blob:"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["https://www.youtube-nocookie.com"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => [name, ...values].join(" "));
  if (options.siteUrl.startsWith("https://")) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

export function securityHeaders(options: CspOptions): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
    // One year. Browsers ignore it on plain http, so local use is unaffected. Subdomains are left
    // out because this app cannot know what else runs on the owner's domain.
    ...(options.siteUrl.startsWith("https://")
      ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
      : []),
  ];
}
