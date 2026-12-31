import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

const production = { siteUrl: "https://example.org", development: false };

describe("contentSecurityPolicy", () => {
  it("allows only this site's scripts, and YouTube's privacy-enhanced player as a frame", () => {
    const csp = contentSecurityPolicy(production);
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).toContain("frame-src https://www.youtube-nocookie.com;");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/https?:\/\/(?!www\.youtube-nocookie\.com)/);
  });

  it("adds the map's origins without paths, and ignores anything that is not an address", () => {
    const csp = contentSecurityPolicy({
      ...production,
      mapStyleUrl: "https://maps.example/style.json?key=1",
      mapSources: "https://tiles.example 'unsafe-eval'; javascript:alert(1)",
    });
    expect(csp).toContain("connect-src 'self' https://maps.example https://tiles.example;");
    expect(csp).not.toContain("key=1");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("javascript");
  });

  it("asks for https only on a site that has it", () => {
    const names = (siteUrl: string) =>
      securityHeaders({ siteUrl, development: false }).map((h) => h.key);
    expect(names("https://example.org")).toContain("Strict-Transport-Security");
    expect(names("http://localhost:3000")).not.toContain("Strict-Transport-Security");
  });
});
