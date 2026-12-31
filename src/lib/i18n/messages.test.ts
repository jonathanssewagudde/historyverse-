import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { footerNav, isRouteAvailable, primaryNav } from "@/config/navigation";
import { supportedLocales } from "@/config/site";

const read = (code: string) =>
  JSON.parse(readFileSync(`src/lib/i18n/messages/${code}.json`, "utf8")) as Record<string, string>;
const codes = supportedLocales.map((l) => l.code).filter((c) => c !== "en");
const keys = Object.keys(read("fr")).sort();

describe("interface translations", () => {
  it("exist for every offered language, and no other", () => {
    expect(readdirSync("src/lib/i18n/messages").sort()).toEqual(
      codes.map((c) => `${c}.json`).sort(),
    );
  });

  it.each(codes)("%s has exactly the same messages, none empty", (code) => {
    const messages = read(code);
    expect(Object.keys(messages).sort()).toEqual(keys);
    expect(Object.values(messages).every((m) => m.trim().length > 0)).toBe(true);
  });

  it("cover every navigation title that is linked", () => {
    const items = [...primaryNav, ...footerNav.flatMap((g) => g.items)];
    const texts = items
      .filter((i) => isRouteAvailable(i.href))
      .flatMap((i) => [i.title, i.description ?? i.title]);
    for (const t of [...texts, ...footerNav.map((g) => g.heading)]) expect(keys).toContain(t);
  });

  it("cover every text the components translate", () => {
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const path = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(path);
        else if (/(?<!\.test)\.tsx$/.test(e.name)) {
          const code = readFileSync(path, "utf8");
          for (const m of code.matchAll(/<T>([^<{]+)<\/T>|\bt\("([^"]+)"\)/g))
            used.add((m[1] ?? m[2])!.trim());
          for (const m of code.matchAll(/<T>\{([^}]+)\}<\/T>/g))
            for (const s of m[1]!.matchAll(/[?:] "([^"]+)"/g)) used.add(s[1]!);
        }
      }
    };
    walk("src/components");
    walk("src/app");
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((u) => !keys.includes(u))).toEqual([]);
  });
});
