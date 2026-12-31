import "server-only";
import { BlockList, isIP } from "node:net";

import { getServerEnv } from "@/server/env";

/**
 * Small in-memory fixed-window rate limiter for cheap public endpoints (e.g. autocomplete).
 * Per process only: with several app instances each enforces its own limit. Sign-in limits are
 * stored in the database instead (see server/auth/auth.ts), and paid answers have a daily budget.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = 0;

  return {
    check(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
      if (now - lastSweep > windowMs) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
        lastSweep = now;
      }
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfterSeconds: 0 };
      }
      entry.count += 1;
      return entry.count <= limit
        ? { allowed: true, retryAfterSeconds: 0 }
        : { allowed: false, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
    },
  };
}

/** Addresses or ranges such as "10.0.0.0/8". Entries that are neither are ignored. */
export function proxyList(entries: readonly string[]): BlockList {
  const list = new BlockList();
  for (const entry of entries) {
    const [address = "", prefix] = entry.split("/");
    const family = isIP(address) === 6 ? "ipv6" : "ipv4";
    const max = family === "ipv6" ? 128 : 32;
    if (!isIP(address)) continue;
    if (prefix === undefined) list.addAddress(address, family);
    else if (/^\d+$/.test(prefix) && Number(prefix) <= max)
      list.addSubnet(address, Number(prefix), family);
  }
  return list;
}

/**
 * The visitor's address, for rate limiting only; it is not stored. Anyone can send an
 * X-Forwarded-For header, and proxies add to its right-hand end, so the left-hand entries prove
 * nothing. With TRUSTED_PROXIES set, the first address from the right that is not one of them is
 * used. Without it, only a header with a single address is believed. The sign-in limits follow the
 * same rule. When no address can be trusted, visitors share one limit.
 */
export function clientKey(
  headers: Headers,
  trusted: readonly string[] = getServerEnv().env.TRUSTED_PROXIES,
): string {
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((h) => h.trim().replace(/^::ffff:(?=\d+\.)/i, ""))
    .filter(Boolean);
  if (trusted.length === 0) return hops.length === 1 && isIP(hops[0]!) ? group(hops[0]!) : "shared";
  const proxies = proxyList(trusted);
  for (const hop of hops.reverse()) {
    if (!isIP(hop)) return "shared";
    if (!proxies.check(hop, isIP(hop) === 6 ? "ipv6" : "ipv4")) return group(hop);
  }
  return "shared";
}

/** One household or phone usually gets a whole /64 of IPv6 addresses, so count it as one visitor. */
function group(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail === undefined ? [] : tail.split(":").filter(Boolean);
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill("0"), ...right]
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":");
}
