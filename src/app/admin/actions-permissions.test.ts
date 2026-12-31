import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Server Actions can be called by anyone who can reach the site, whatever page they see. So every
 * exported action in the Studio must check a permission itself, before anything else it awaits.
 */
const root = path.join(process.cwd(), "src/app/admin");
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) =>
  f.endsWith(".ts"),
);
const actionFiles = files.filter((f) =>
  /^["']use server["']/m.test(readFileSync(path.join(root, f), "utf8")),
);

const actions = actionFiles.flatMap((file) => {
  const source = readFileSync(path.join(root, file), "utf8");
  return source
    .split(/^(?=export async function )/m)
    .slice(1)
    .map((body) => ({ file, name: /function (\w+)/.exec(body)![1]!, body: body.split(/^}/m)[0]! }));
});

describe("Studio server actions", () => {
  it("are found", () => {
    expect(actions.length).toBeGreaterThan(20);
  });

  it("export only plain async functions, so none can be missed here", () => {
    for (const file of actionFiles) {
      const source = readFileSync(path.join(root, file), "utf8");
      expect(source, file).not.toMatch(/^export (?!async function |type |interface )/m);
    }
  });

  it.each(actions)("$name in $file checks a permission first", ({ body }) => {
    expect(/await\s+([\w.]+)\(/.exec(body)?.[1]).toMatch(/^(assertPermission|getCurrentUser)$/);
  });
});
