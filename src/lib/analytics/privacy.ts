/** What may be counted. Pure, so the rules are easy to test and to describe on /privacy. */

const COUNTED_PAGES = new Set([
  "/",
  "/about",
  "/ask-history",
  "/civilizations",
  "/collections",
  "/countries",
  "/documentaries",
  "/events",
  "/explore",
  "/family-trees",
  "/kingdoms",
  "/map",
  "/monarchs",
  "/people",
  "/presidents",
  "/privacy",
  "/quiz",
  "/search",
  "/stories",
  "/timeline",
  "/today-in-history",
]);

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * What a page counts as. Account, library and Studio pages are never counted, and a collection is
 * counted without saying which one, because it may be private.
 */
export function countedPage(path: string): { key: string; article: boolean } | null {
  if (COUNTED_PAGES.has(path)) return { key: path, article: false };
  const [, section, slug, ...rest] = path.split("/");
  if (!section || !slug || rest.length > 0) return null;
  if (section === "collections") return { key: "/collections/[id]", article: false };
  if (!SLUG.test(slug) || path.length > 200) return null;
  if (section === "family-trees") return { key: "/family-trees/[slug]", article: false };
  return { key: path, article: true };
}

/** Host name of an outside site, without "www."; never the full address of the page. */
export function referrerHost(value: unknown, ownHost: string): string | null {
  if (typeof value !== "string" || value.length > 253) return null;
  const host = value.toLowerCase().replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host)) return null;
  return host === ownHost.toLowerCase().replace(/^www\./, "") ? null : host;
}

/**
 * The search words as they are counted, or null when they might identify someone: addresses,
 * links, long numbers, or whole sentences.
 */
export function countableSearch(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const q = raw.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  if (q.length < 2 || q.length > 80 || q.split(" ").length > 10) return null;
  if (/[@\\<>]|https?:|www\.|\p{Cc}/u.test(q)) return null;
  if (/\d[\d\s().+-]{4,}\d/.test(q)) return null;
  return q;
}

/** Reader asked not to be counted: Do Not Track or Global Privacy Control. */
export const optedOut = (headers: Headers) =>
  headers.get("dnt") === "1" || headers.get("sec-gpc") === "1";
