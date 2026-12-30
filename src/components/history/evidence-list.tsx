import type { Evidence } from "@/server/history/evidence";

/** Where a fact comes from. Shown next to every fact on the timeline, map and family trees. */
export function EvidenceList({ sources }: { sources: Evidence[] }) {
  return (
    <ul className="mt-1 text-xs text-muted-foreground">
      {sources.map((s, i) => (
        <li key={i}>
          Source:{" "}
          {s.url ? (
            <a
              href={s.url}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline underline-offset-4"
            >
              {s.title} (new tab)
            </a>
          ) : (
            s.title
          )}
          {s.locator && `, ${s.locator}`}
        </li>
      ))}
    </ul>
  );
}

/** "probable", "by tradition"… shown whenever a fact is not firmly documented. */
export function CertaintyNote({ certainty }: { certainty: string | null }) {
  if (!certainty) return null;
  return (
    <span className="rounded-full border border-dashed border-pink px-2 py-0.5 font-mono text-xs whitespace-nowrap">
      {certainty}
    </span>
  );
}
