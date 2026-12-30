import type { Route } from "next";
import Link from "next/link";

import { NODE } from "@/lib/history/family-tree";
import { cn } from "@/lib/utils";
import type { FamilyTree } from "@/server/history/evidence";

/** The drawn tree. The same relationships are written out as text below it. */
export function FamilyTreeChart({ tree }: { tree: FamilyTree }) {
  const people = new Map(tree.members.map((m) => [m.id, m]));
  const nameOf = (id: string) => people.get(id)!.name;
  return (
    <div className="space-y-4">
      {tree.layout.groups.map((group, i) => (
        <div
          key={i}
          role="region"
          tabIndex={0}
          aria-label={`Family group ${i + 1}: ${group.people.length === 1 ? nameOf(group.people[0]!.id) : `${group.people.length} people, from ${nameOf(group.people[0]!.id)}`}`}
          className="overflow-x-auto rounded-3xl border bg-card p-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="relative" style={{ width: group.width, height: group.height }}>
            <svg
              aria-hidden
              width={group.width}
              height={group.height}
              className="absolute inset-0 overflow-visible text-muted-foreground"
            >
              {group.lines.map((l, k) => (
                <path
                  key={k}
                  d={l.d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={l.type === "SPOUSE_OF" ? 4 : 2}
                  strokeDasharray={l.tentative ? "6 5" : undefined}
                />
              ))}
            </svg>
            <ul>
              {group.people.map((p) => {
                const m = people.get(p.id)!;
                const office = m.offices[0];
                const body = (
                  <>
                    <span className="line-clamp-2 text-sm leading-tight font-bold">{m.name}</span>
                    {office && (
                      <span className="text-xs leading-tight">
                        {office.when ? `in office ${office.when}` : office.name}
                      </span>
                    )}
                    {m.life && <span className="text-xs leading-tight opacity-80">{m.life}</span>}
                  </>
                );
                const box = cn(
                  "absolute flex flex-col justify-center gap-0.5 rounded-2xl border px-3 py-1.5",
                  office ? "border-lime bg-lime text-lime-foreground" : "bg-background",
                );
                const at = { left: p.x, top: p.y, width: NODE.width, height: NODE.height };
                return (
                  <li key={p.id}>
                    {m.href ? (
                      <Link
                        href={m.href as Route}
                        className={cn(
                          box,
                          "outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        )}
                        style={at}
                      >
                        {body}
                      </Link>
                    ) : (
                      <div className={box} style={at}>
                        {body}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ))}
    </div>
  );
}
