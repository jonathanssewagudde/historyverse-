import Link from "next/link";

import { ContactLine, ProsePage } from "@/components/site/prose-page";
import { Badge } from "@/components/ui/badge";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "About",
  description: "How HISTORYVERSE researches, writes, checks and corrects its articles.",
  path: "/about",
});

/** Public summary of EDITORIAL_POLICY.md. */
export default function AboutPage() {
  return (
    <ProsePage
      kicker="how it works"
      title="About HISTORYVERSE"
      lead="History you can check. Every article says where its facts come from, and an editor approves it before you see it."
    >
      <section>
        <h2>Where the facts come from</h2>
        <p>
          Research starts with open sources such as Wikidata, Wikipedia, library catalogues and
          public archives, and the books they point to. Each fact in an article is tied to at least
          one source you can open. Uncertain dates say so, and where historians disagree, the
          article gives each side with its source.
        </p>
      </section>
      <section>
        <h2>What AI does, and what it does not</h2>
        <p>
          AI helps to gather sources and may write a first draft or a narration. A person reviews
          the sources and approves the text. Nothing written by AI is published on its own.
        </p>
        <p className="mt-3">
          Pictures made by AI always carry this label:{" "}
          <Badge variant="reconstruction">AI reconstruction</Badge> They are illustrations, never
          evidence. Archive pictures are shown with their creator, source and licence.
        </p>
      </section>
      <section>
        <h2>What is not here yet</h2>
        <p>
          Coverage grows one checked article at a time, so many subjects are still missing. Menus
          are available in nine languages; the translations were made by AI and are waiting for
          native speakers to check them. Articles are in English.
        </p>
      </section>
      <section>
        <h2>Found a mistake?</h2>
        <p>
          Sign in and use &ldquo;Suggest a correction&rdquo; at the end of any article. An editor
          reads every one, and changes are recorded in the article&apos;s history.
        </p>
      </section>
      <section>
        <h2>Contact</h2>
        <ContactLine />
        <p className="mt-3">
          How we treat your data is on the{" "}
          <Link href="/privacy" className="font-medium text-primary underline underline-offset-4">
            privacy page
          </Link>
          .
        </p>
      </section>
    </ProsePage>
  );
}
