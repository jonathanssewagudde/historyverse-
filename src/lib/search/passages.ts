import { plainText } from "./text";

export interface PassageSource {
  title: string;
  url: string | null;
  locator: string | null;
}

export interface Passage {
  sectionId: string | null;
  heading: string | null;
  body: string;
  sources: PassageSource[];
}

export interface SectionInput {
  id: string | null;
  heading: string | null;
  body: string;
  /** The section's citations; `marker` is the n of its [^n] marks. */
  sources: (PassageSource & { marker: number })[];
}

const SHORT = 240;

/**
 * Split article sections into passages: whole paragraphs, with a short paragraph joined to the
 * next one of its section. Each passage carries only the sources its own text cites.
 */
export function splitPassages(sections: SectionInput[]): Passage[] {
  const passages: Passage[] = [];
  for (const section of sections) {
    const paragraphs = section.body
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    let current = "";
    const flush = () => {
      if (!current) return;
      const markers = new Set([...current.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1])));
      const sources = new Map<string, PassageSource>();
      for (const { marker, title, url, locator } of section.sources) {
        if (markers.has(marker)) sources.set(`${title}|${locator}`, { title, url, locator });
      }
      passages.push({
        sectionId: section.id,
        heading: section.heading,
        body: plainText(current),
        sources: [...sources.values()],
      });
      current = "";
    };
    for (const p of paragraphs) {
      current = current ? `${current}\n\n${p}` : p;
      if (current.length >= SHORT) flush();
    }
    flush();
  }
  return passages;
}
