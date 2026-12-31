import type { Route } from "next";
import Link from "next/link";

/** A card's name, linked once its article is published. The link covers the whole card. */
export function TopicLink({ path, children }: { path?: string; children: React.ReactNode }) {
  if (!path) return children;
  return (
    <Link
      href={path as Route}
      className="outline-none after:absolute after:inset-0 after:rounded-3xl hover:text-primary focus-visible:after:ring-2 focus-visible:after:ring-ring"
    >
      {children}
    </Link>
  );
}
