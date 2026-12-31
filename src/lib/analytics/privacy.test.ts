import { describe, expect, it } from "vitest";
import { countableSearch, countedPage, optedOut, referrerHost } from "./privacy";

describe("what may be counted", () => {
  it("counts public pages, and nothing about accounts or the Studio", () => {
    expect(countedPage("/")).toEqual({ key: "/", article: false });
    expect(countedPage("/kingdoms/buganda")).toEqual({ key: "/kingdoms/buganda", article: true });
    for (const path of ["/profile", "/bookmarks", "/admin", "/admin/users/x", "/sign-in", "x"])
      expect(countedPage(path), path).toBeNull();
  });

  it("does not say which collection was opened", () => {
    expect(countedPage("/collections/abc123")?.key).toBe("/collections/[id]");
  });

  it("keeps only the host of another site", () => {
    expect(referrerHost("www.Example.org", "history.example")).toBe("example.org");
    expect(referrerHost("history.example", "www.history.example")).toBeNull();
    for (const bad of ["example.org/private?x=1", "10.0.0.1", "localhost", "<b>.x", 4])
      expect(referrerHost(bad, "history.example")).toBeNull();
  });

  it("drops searches that could identify a person", () => {
    expect(countableSearch("  Mali   Empire ")).toBe("mali empire");
    expect(countableSearch("what happened in 1962?")).toBe("what happened in 1962?");
    for (const bad of [
      "someone@example.org",
      "+256 700 123 456",
      "https://example.org/x",
      "a",
      "x".repeat(81),
      "a sentence that goes on and on with far too many words",
    ])
      expect(countableSearch(bad), bad).toBeNull();
  });

  it("respects both opt-out signals", () => {
    expect(optedOut(new Headers({ dnt: "1" }))).toBe(true);
    expect(optedOut(new Headers({ "sec-gpc": "1" }))).toBe(true);
    expect(optedOut(new Headers())).toBe(false);
  });
});
