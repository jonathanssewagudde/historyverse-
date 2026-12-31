import { Search } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { NavLink } from "@/components/site/nav-link";
import { popularSearches } from "@/server/analytics/counts";
import { getDb } from "@/server/db/client";

/** What readers search for most; until there is enough of that, suggestions that say they are. */
export function PopularSearches({ suggestions }: { suggestions: string[] }) {
  return (
    <Suspense fallback={<SearchList searches={suggestions} ranked={false} />}>
      <Ranked suggestions={suggestions} />
    </Suspense>
  );
}

async function Ranked({ suggestions }: { suggestions: string[] }) {
  await connection();
  const popular = await popularSearches(getDb()).catch(() => []);
  return popular.length >= 3 ? (
    <SearchList searches={popular} ranked />
  ) : (
    <SearchList searches={suggestions} ranked={false} />
  );
}

export function SearchList({ searches, ranked }: { searches: string[]; ranked: boolean }) {
  return (
    <div>
      <ul className="flex flex-wrap gap-2.5">
        {searches.map((q) => (
          <li key={q}>
            <NavLink
              item={{ title: q, href: `/search?q=${encodeURIComponent(q)}`, milestone: 6 }}
              className="inline-flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-medium transition hover:border-primary"
            >
              <Search className="size-3.5 text-primary" aria-hidden />
              {q}
            </NavLink>
          </li>
        ))}
      </ul>
      <p className="mt-4 font-mono text-xs text-muted-foreground">
        {ranked
          ? "Most searched subjects of the last 30 days."
          : "Ideas from our editors. Not every subject has an article yet."}
      </p>
    </div>
  );
}
