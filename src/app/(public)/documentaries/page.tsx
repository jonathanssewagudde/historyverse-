import { LatestDocumentaries } from "@/components/home/latest-documentaries";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Documentaries",
  description: "HISTORYVERSE documentaries, each made from a sourced and reviewed article.",
  path: "/documentaries",
});

export default function DocumentariesPage() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>🎬</span>
        now streaming
      </p>
      <h1 className="text-4xl font-extrabold sm:text-6xl">Documentaries</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted-foreground">
        Every film is made from a sourced article that an editor reviewed. Its narration follows
        that text, its images are credited with their licences, and any AI-made reconstruction is
        labelled on screen.
      </p>
      <div className="mt-10">
        <LatestDocumentaries
          limit={48}
          empty="Documentaries appear here once they have been reviewed and an administrator has approved their release."
        />
      </div>
    </div>
  );
}
