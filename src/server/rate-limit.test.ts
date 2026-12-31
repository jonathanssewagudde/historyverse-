import { describe, expect, it } from "vitest";
import { clientKey, createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows up to the limit per window, then refuses with a retry time", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 10_000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 1).allowed).toBe(true);
    expect(limiter.check("a", 2)).toEqual({ allowed: false, retryAfterSeconds: 10 });
    expect(limiter.check("b", 2).allowed).toBe(true);
    expect(limiter.check("a", 10_001).allowed).toBe(true);
  });

  const via = (value: string, trusted: string[] = []) =>
    clientKey(new Headers({ "x-forwarded-for": value }), trusted);

  it("does not believe an address the visitor could have written", () => {
    expect(via("203.0.113.5")).toBe("203.0.113.5");
    expect(via("1.2.3.4, 203.0.113.5")).toBe("shared");
    expect(via("not-an-address")).toBe("shared");
    expect(clientKey(new Headers(), [])).toBe("shared");
  });

  it("reads past trusted proxies from the right", () => {
    const trusted = ["10.0.0.0/8", "nonsense", "10.0.0.0/99"];
    expect(via("1.2.3.4, 203.0.113.5, 10.0.0.1", trusted)).toBe("203.0.113.5");
    expect(via("1.2.3.4, 203.0.113.5", trusted)).toBe("203.0.113.5");
    expect(via("::ffff:203.0.113.5, 10.0.0.1", trusted)).toBe("203.0.113.5");
    expect(via("10.0.0.2, 10.0.0.1", trusted)).toBe("shared");
  });

  it("counts one IPv6 network as one visitor", () => {
    expect(via("2001:db8:1:2::1")).toBe(via("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"));
    expect(via("2001:db8:1:2::1")).not.toBe(via("2001:db8:1:3::1"));
  });
});
