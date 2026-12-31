import { describe, expect, it } from "vitest";
import { articleJsonLd, serializeJsonLd, videoJsonLd } from "./json-ld";

const article = {
  path: "/kingdoms/buganda",
  title: "Buganda </script><script>alert(1)</script>",
  summary: null,
  publishedAt: "2026-01-02T00:00:00.000Z",
  updatedAt: "2026-01-03T00:00:00.000Z",
  subject: { name: "Buganda", wikidataId: "Q473748" },
  hero: null,
  references: [
    { title: "A Country Study", url: "https://example.org/a" },
    { title: "A Country Study", url: "https://example.org/a" },
    { title: "A book", url: null },
  ],
};

describe("structured data", () => {
  it("states what the article shows, with each source once", () => {
    const [data, crumbs] = articleJsonLd(article, { title: "Kingdoms", path: "/kingdoms" });
    expect(data).toMatchObject({
      "@type": "Article",
      dateModified: article.updatedAt,
      author: { "@type": "Organization" },
      about: { sameAs: "https://www.wikidata.org/wiki/Q473748" },
    });
    expect(data!.citation).toEqual([
      { "@type": "CreativeWork", name: "A Country Study", url: "https://example.org/a" },
      { "@type": "CreativeWork", name: "A book" },
    ]);
    expect(data).not.toHaveProperty("image");
    expect(crumbs!.itemListElement).toHaveLength(3);
  });

  it("cannot be used to close the script element", () => {
    const text = serializeJsonLd(articleJsonLd(article, { title: "K", path: "/kingdoms" }));
    expect(text).not.toContain("<");
    expect(JSON.parse(text)[0].headline).toBe(article.title);
  });

  it("describes a video only once it has been published", () => {
    const video = { videoId: "abc", title: "Buganda", publishedAt: null };
    expect(videoJsonLd(video)).toBeNull();
    expect(videoJsonLd({ ...video, publishedAt: new Date(0) })).toMatchObject({
      uploadDate: "1970-01-01T00:00:00.000Z",
    });
  });
});
