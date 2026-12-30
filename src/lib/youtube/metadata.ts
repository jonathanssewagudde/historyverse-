import { RECONSTRUCTION_LABEL } from "@/lib/media/labels";
import type { Manifest } from "@/lib/video/manifest";

/**
 * Title, description, chapters and tags for a YouTube upload, built from the documentary and its
 * render manifest. Pure functions. Limits are YouTube's documented ones (videos resource):
 * title 100 characters, description 5000 bytes, tags 500 characters by YouTube's own counting,
 * and no "<" or ">" in the title or description.
 */

export const TITLE_MAX = 100;
export const DESCRIPTION_MAX_BYTES = 5000;
export const TAGS_MAX = 500;
/** YouTube needs at least three chapters, the first at 00:00, each at least ten seconds long. */
const CHAPTER_MIN_SECONDS = 10;
const CHAPTER_MIN_COUNT = 3;

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;
/** YouTube rejects angle brackets; single guillemets keep the meaning. */
export const clean = (s: string) =>
  s
    .replace(/</g, "‹")
    .replace(/>/g, "›")
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, "");

export interface Chapter {
  start: number;
  title: string;
}

export function timestamp(seconds: number, hours: boolean): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return hours ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/**
 * Chapters from the scene plan: one per part of the documentary structure. Parts shorter than
 * ten seconds join the previous one. Returns [] when fewer than three would remain, because
 * YouTube then ignores the list.
 */
export function buildChapters(
  scenes: { label: string; seconds: number }[],
  introTitle = "Introduction",
): Chapter[] {
  const parts: { title: string; start: number; length: number }[] = [];
  let clock = 0;
  for (const scene of scenes) {
    const last = parts.at(-1);
    if (last && last.title === scene.label) last.length += scene.seconds;
    else parts.push({ title: scene.label, start: clock, length: scene.seconds });
    clock += scene.seconds;
  }
  if (parts[0]) parts[0].title = introTitle;
  const merged: typeof parts = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (last && (part.length < CHAPTER_MIN_SECONDS || last.length < CHAPTER_MIN_SECONDS)) {
      last.length += part.length;
    } else merged.push({ ...part });
  }
  if (merged.length < CHAPTER_MIN_COUNT) return [];
  return merged.map((p) => ({ start: Math.floor(p.start), title: p.title }));
}

/** Length of a tag list the way YouTube counts it: commas count, and so do the quotation marks
 * YouTube adds around a tag that contains a space. */
export function tagsLength(tags: string[]): number {
  return (
    tags.reduce((n, t) => n + t.length + (t.includes(" ") ? 2 : 0), 0) +
    Math.max(0, tags.length - 1)
  );
}

/** Tidy a tag list: trimmed, no duplicates, no commas or brackets, within YouTube's limit. */
export function normalizeTags(raw: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of raw) {
    const tag = value
      .replace(/[<>,"]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    if (tagsLength([...tags, tag]) > TAGS_MAX) break;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function buildTitle(title: string): string {
  const t = clean(title).replace(/\s+/g, " ").trim();
  return t.length <= TITLE_MAX ? t : `${t.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

export interface DescriptionInput {
  /** The editable opening paragraph. */
  intro: string;
  /** Public address of the published article, or null when it is not published. */
  articleUrl: string | null;
  chapters: Chapter[];
  durationSeconds: number;
  manifest: Manifest;
  siteName: string;
}

export interface BuiltDescription {
  text: string;
  /** Sources left out for space (they remain in the article). */
  omittedSources: number;
  problems: string[];
}

/**
 * The description. Credits the licences require (pictures, music), the AI disclosure and the
 * narration note always go in; the list of sources fills the space that is left.
 */
export function buildDescription(input: DescriptionInput): BuiltDescription {
  const m = input.manifest;
  const problems: string[] = [];
  const hours = input.durationSeconds >= 3600;
  const blocks: string[] = [];
  const intro = clean(input.intro).trim();
  if (intro) blocks.push(intro);
  if (input.articleUrl) blocks.push(`Read the full article, with its sources: ${input.articleUrl}`);
  if (input.chapters.length > 0) {
    blocks.push(
      [
        "Chapters",
        ...input.chapters.map((c) => `${timestamp(c.start, hours)} ${clean(c.title)}`),
      ].join("\n"),
    );
  }

  const about: string[] = [];
  if (m.containsAiReconstruction) {
    about.push(
      `This film contains AI-generated historical reconstructions. Each is labelled on screen: “${RECONSTRUCTION_LABEL}”. They are illustrations, not historical evidence.`,
    );
  }
  const voices = [
    ...new Set(
      m.narration.map((n) =>
        n.source === "SYNTHESIZED"
          ? `synthetic voice (${[n.provider, n.voice].filter(Boolean).join(", ")})`
          : "recorded narration",
      ),
    ),
  ];
  if (voices.length > 0) about.push(`Narration: ${voices.join("; ")}.`);
  if (about.length > 0) blocks.push(["About this film", ...about].join("\n"));

  if (m.images.length > 0) {
    blocks.push(
      [
        "Image credits",
        ...m.images.map((i) =>
          clean(
            `• ${i.title} — ${i.kind}. ${i.license}. ${i.attribution}${i.source ? ` (${i.source})` : ""}`,
          ),
        ),
      ].join("\n"),
    );
  }
  if (m.music) {
    blocks.push(
      clean(
        `Music\n• ${m.music.title} — ${m.music.license}${m.music.attribution ? `. ${m.music.attribution}` : ""}`,
      ),
    );
  }
  const footer = `Produced by ${input.siteName}.`;
  const join = (extra: string[]) => [...blocks, ...extra, footer].join("\n\n");

  if (bytes(join([])) > DESCRIPTION_MAX_BYTES) {
    problems.push(
      "The required credits do not fit in YouTube's 5000-byte description. Shorten the opening paragraph or use fewer pictures.",
    );
    return { text: join([]), omittedSources: m.sources.length, problems };
  }
  // Sources: as many as fit, never cut mid-title.
  const lines = m.sources.map((s) => clean(`• ${s.title}`));
  let kept = lines.length;
  const sourcesBlock = (n: number) => {
    if (lines.length === 0) return [];
    const rest = lines.length - n;
    const tail =
      rest > 0 ? [`…and ${rest} more${input.articleUrl ? ", listed in the article." : "."}`] : [];
    return [["Sources cited in the narration", ...lines.slice(0, n), ...tail].join("\n")];
  };
  while (kept > 0 && bytes(join(sourcesBlock(kept))) > DESCRIPTION_MAX_BYTES) kept -= 1;
  const withSources =
    bytes(join(sourcesBlock(kept))) <= DESCRIPTION_MAX_BYTES ? sourcesBlock(kept) : [];
  return {
    text: join(withSources),
    omittedSources: lines.length - (withSources.length > 0 ? kept : 0),
    problems,
  };
}

/** Problems that would make YouTube reject the metadata. */
export function metadataProblems(meta: {
  title: string;
  description: string;
  tags: string[];
}): string[] {
  const problems: string[] = [];
  if (meta.title.trim().length === 0) problems.push("The title is empty.");
  if (meta.title.length > TITLE_MAX)
    problems.push(`The title is longer than ${TITLE_MAX} characters.`);
  if (/[<>]/.test(meta.title) || /[<>]/.test(meta.description)) {
    problems.push("YouTube does not accept “<” or “>” in the title or description.");
  }
  if (bytes(meta.description) > DESCRIPTION_MAX_BYTES) {
    problems.push(`The description is longer than ${DESCRIPTION_MAX_BYTES} bytes.`);
  }
  if (tagsLength(meta.tags) > TAGS_MAX)
    problems.push(`The tags are longer than ${TAGS_MAX} characters.`);
  return problems;
}
