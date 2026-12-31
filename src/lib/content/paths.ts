/** Public sections with article pages, and the article templates each one shows. */
export const sectionTemplates = {
  kingdoms: ["KINGDOM"],
  countries: ["COUNTRY"],
  people: ["BIOGRAPHY", "MONARCH", "PRESIDENT"],
  civilizations: ["CIVILIZATION"],
  events: ["EVENT"],
  stories: ["INVENTION", "GENERAL"],
} as const;

export type PublicSection = keyof typeof sectionTemplates;

export const publicSections = Object.keys(sectionTemplates) as PublicSection[];

/** Public URL of an article, by template. */
export function articlePath(template: string, slug: string): string | null {
  const section = publicSections.find((s) =>
    (sectionTemplates[s] as readonly string[]).includes(template),
  );
  return section ? `/${section}/${slug}` : null;
}
