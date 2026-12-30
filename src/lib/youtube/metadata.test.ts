import { describe, expect, it } from "vitest";

import type { Manifest } from "@/lib/video/manifest";
import {
  buildChapters,
  buildDescription,
  buildTitle,
  DESCRIPTION_MAX_BYTES,
  metadataProblems,
  normalizeTags,
  tagsLength,
  timestamp,
} from "./metadata";

const manifest = (over: Partial<Manifest> = {}): Manifest => ({
  documentary: "Testland",
  script: { version: 1, approvedBy: "Editor", approvedAt: null },
  render: { id: "r1", format: "LANDSCAPE_1080P", width: 1920, height: 1080, seconds: 120 },
  containsAiReconstruction: false,
  images: [
    {
      title: "Court engraving",
      kind: "Historical artwork",
      source: "Wikimedia Commons",
      sourceUrl: null,
      license: "CC BY 4.0",
      attribution: "A. Engraver <1890>",
      scenes: [1],
    },
  ],
  narration: [
    { scene: 1, source: "SYNTHESIZED", provider: "espeak", voice: "en-gb", voiceLicense: "x" },
  ],
  syntheticVoice: true,
  music: null,
  sources: [{ title: "A History of Testland", url: null, scenes: [1] }],
  generatedAt: "2026-11-13T00:00:00.000Z",
  ...over,
});

describe("chapters", () => {
  it("makes one chapter per part, starting at 00:00", () => {
    const chapters = buildChapters([
      { label: "Hook", seconds: 20 },
      { label: "Background", seconds: 30 },
      { label: "Background", seconds: 25 },
      { label: "Conclusion", seconds: 15 },
    ]);
    expect(chapters).toEqual([
      { start: 0, title: "Introduction" },
      { start: 20, title: "Background" },
      { start: 75, title: "Conclusion" },
    ]);
  });

  it("joins parts shorter than ten seconds to their neighbour", () => {
    const chapters = buildChapters([
      { label: "Hook", seconds: 6 },
      { label: "Background", seconds: 30 },
      { label: "Origins", seconds: 4 },
      { label: "Significance", seconds: 30 },
      { label: "Conclusion", seconds: 12 },
    ]);
    expect(chapters).toEqual([
      { start: 0, title: "Introduction" },
      { start: 40, title: "Significance" },
      { start: 70, title: "Conclusion" },
    ]);
  });

  it("gives no chapters when fewer than three remain (YouTube would ignore them)", () => {
    expect(
      buildChapters([
        { label: "Hook", seconds: 60 },
        { label: "Conclusion", seconds: 60 },
      ]),
    ).toEqual([]);
    expect(buildChapters([])).toEqual([]);
  });

  it("formats timestamps with hours only for long films", () => {
    expect(timestamp(75, false)).toBe("01:15");
    expect(timestamp(3675, true)).toBe("1:01:15");
  });
});

describe("tags", () => {
  it("counts the way YouTube does: commas, and quotes around tags with spaces", () => {
    expect(tagsLength(["Foo-Baz"])).toBe(7);
    expect(tagsLength(["Foo Baz"])).toBe(9);
    expect(tagsLength(["a", "b c"])).toBe(1 + 5 + 1);
  });

  it("cleans, de-duplicates and stays within 500 characters", () => {
    expect(normalizeTags([" Buganda ", "buganda", "history, <africa>", ""])).toEqual([
      "Buganda",
      "history africa",
    ]);
    const many = normalizeTags(Array.from({ length: 200 }, (_, i) => `tag number ${i}`));
    expect(tagsLength(many)).toBeLessThanOrEqual(500);
    expect(tagsLength([...many, "tag number 999"])).toBeGreaterThan(500);
  });
});

describe("title", () => {
  it("removes angle brackets and keeps to 100 characters", () => {
    expect(buildTitle("  Kings <and> queens ")).toBe("Kings ‹and› queens");
    const long = buildTitle("x".repeat(150));
    expect(long).toHaveLength(100);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("description", () => {
  const base = {
    intro: "The story of Testland.",
    articleUrl: "https://example.org/articles/testland",
    chapters: [
      { start: 0, title: "Introduction" },
      { start: 20, title: "Background" },
      { start: 75, title: "Conclusion" },
    ],
    durationSeconds: 120,
    siteName: "HISTORYVERSE",
  };

  it("lists the article, chapters, narration, credits and sources", () => {
    const { text, problems, omittedSources } = buildDescription({ ...base, manifest: manifest() });
    expect(problems).toEqual([]);
    expect(omittedSources).toBe(0);
    expect(text).toBe(
      [
        "The story of Testland.",
        "Read the full article, with its sources: https://example.org/articles/testland",
        "Chapters\n00:00 Introduction\n00:20 Background\n01:15 Conclusion",
        "About this film\nNarration: synthetic voice (espeak, en-gb).",
        "Image credits\n• Court engraving — Historical artwork. CC BY 4.0. A. Engraver ‹1890› (Wikimedia Commons)",
        "Sources cited in the narration\n• A History of Testland",
        "Produced by HISTORYVERSE.",
      ].join("\n\n"),
    );
    expect(metadataProblems({ title: "Testland", description: text, tags: [] })).toEqual([]);
  });

  it("always discloses AI reconstructions and credits music", () => {
    const { text } = buildDescription({
      ...base,
      articleUrl: null,
      chapters: [],
      manifest: manifest({
        containsAiReconstruction: true,
        music: { title: "Calm bed", license: "CC0 1.0 Universal", attribution: "A. Composer" },
        narration: [
          {
            scene: 1,
            source: "UPLOADED_RECORDING",
            provider: "recording",
            voice: "N",
            voiceLicense: "x",
          },
        ],
      }),
    });
    expect(text).toContain(
      "This film contains AI-generated historical reconstructions. Each is labelled on screen: “AI-Generated Historical Reconstruction — Not an Authentic Photograph”.",
    );
    expect(text).toContain("Narration: recorded narration.");
    expect(text).toContain("Music\n• Calm bed — CC0 1.0 Universal. A. Composer");
    expect(text).not.toContain("Read the full article");
    expect(text).not.toContain("Chapters");
  });

  it("drops sources that do not fit, never the credits, and says how many", () => {
    const sources = Array.from({ length: 200 }, (_, i) => ({
      title: `A very long source title about the history of Testland, volume ${i}`,
      url: null,
      scenes: [1],
    }));
    const { text, omittedSources, problems } = buildDescription({
      ...base,
      manifest: manifest({ sources }),
    });
    expect(problems).toEqual([]);
    expect(new TextEncoder().encode(text).byteLength).toBeLessThanOrEqual(DESCRIPTION_MAX_BYTES);
    expect(omittedSources).toBeGreaterThan(100);
    expect(text).toContain(`…and ${omittedSources} more, listed in the article.`);
    expect(text).toContain("Image credits\n• Court engraving");
    expect(text.endsWith("Produced by HISTORYVERSE.")).toBe(true);
  });

  it("reports a problem when the required credits alone are too long", () => {
    const images = Array.from({ length: 120 }, (_, i) => ({
      ...manifest().images[0]!,
      title: `Engraving number ${i} with a long descriptive title`,
    }));
    const { problems } = buildDescription({ ...base, manifest: manifest({ images }) });
    expect(problems).toEqual([expect.stringMatching(/required credits do not fit/)]);
  });
});

describe("metadataProblems", () => {
  it("catches what YouTube would reject", () => {
    expect(metadataProblems({ title: "", description: "a <b>", tags: ["x".repeat(501)] })).toEqual([
      "The title is empty.",
      "YouTube does not accept “<” or “>” in the title or description.",
      "The tags are longer than 500 characters.",
    ]);
    expect(
      metadataProblems({ title: "t".repeat(101), description: "é".repeat(2501), tags: [] }),
    ).toEqual([
      "The title is longer than 100 characters.",
      "The description is longer than 5000 bytes.",
    ]);
  });
});
