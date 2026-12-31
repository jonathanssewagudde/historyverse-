import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { availableRoutes } from "../src/config/navigation";
import { withTestClient } from "../tests/support/database";

/** Security policy, pages added for the launch, counting, errors, and a reader's own data. */
const PASSWORD = "correct horse battery staple";

async function signUp(page: Page, name: string, role?: string) {
  const email = `e2e-launch-${Date.now()}-${Math.random().toString(36).slice(2)}@test.invalid`;
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  if (role)
    await withTestClient((c) =>
      c.query(`UPDATE "users" SET "role" = $2::"UserRole" WHERE "email" = $1`, [email, role]),
    );
  return email;
}

const count = (kind: string, key: string) =>
  withTestClient(async (c) => {
    const { rows } = await c.query<{ n: string | null }>(
      `SELECT sum("count") AS n FROM "daily_counts" WHERE "kind" = $1::"CountKind" AND "key" = $2`,
      [kind, key],
    );
    return Number(rows[0]?.n ?? 0);
  });

const navigationPages = (wanted: (path: string) => boolean) =>
  [...availableRoutes].filter(
    (path) => wanted(path) && !["/profile", "/bookmarks", "/notifications"].includes(path),
  );

const NEW_PAGES = [
  "/about",
  "/privacy",
  "/civilizations",
  "/events",
  "/stories",
  "/presidents",
  "/monarchs",
];

test("the security policy is sent and no page breaks it", async ({ page }) => {
  const broken: string[] = [];
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) broken.push(`${page.url()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => broken.push(`${page.url()}: ${e.message}`));
  const policy = (await page.goto("/"))!.headers()["content-security-policy"]!;
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain("unsafe-eval");
  for (const path of ["/map", "/timeline", "/search?q=buganda", "/quiz", "/sign-in", "/about"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
  // The map runs in a worker and draws with WebGL, so give it time to start.
  await page.goto("/map");
  await page.waitForLoadState("networkidle");
  expect(broken).toEqual([]);
});

test("a script from another site is refused", async ({ page }) => {
  await page.route("https://evil.example/**", (r) =>
    r.fulfill({ contentType: "text/javascript", body: "window.pwned = true" }),
  );
  await page.goto("/about");
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = "https://evil.example/x.js";
        s.onload = s.onerror = resolve;
        document.head.append(s);
      }),
  );
  expect(await page.evaluate(() => "pwned" in window)).toBe(false);
});

test("a test copy without a public address keeps search engines out", async ({ request }) => {
  expect(await (await request.get("/robots.txt")).text()).toMatch(/Disallow: \/$/m);
  const image = await request.get("/share.png");
  expect(image.headers()["content-type"]).toBe("image/png");
});

test("new pages have a heading and one address", async ({ page }) => {
  for (const path of NEW_PAGES) {
    await page.goto(path);
    await expect(page.locator("#main").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`${path}$`),
    );
  }
});

const violationsOn = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(page.locator("#main").getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.locator("#main [aria-busy=true]")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${path} ${v.id}: ${n.html.slice(0, 160)}`));
};

const PUBLIC = navigationPages((path) => !path.startsWith("/admin"));
const STUDIO = navigationPages((path) => path.startsWith("/admin"));

for (const colorScheme of ["dark", "light"] as const) {
  test(`no page for visitors has an accessibility violation (${colorScheme})`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const found: string[] = [];
    for (const path of PUBLIC) found.push(...(await violationsOn(page, path)));
    expect(found).toEqual([]);
  });
}

test("no Studio page has an accessibility violation", async ({ page, isMobile }) => {
  test.skip(isMobile, "the same pages in one browser are enough");
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signUp(page, "Axel Checker", "SUPER_ADMINISTRATOR");
  const found: string[] = [];
  for (const path of [...STUDIO, "/profile", "/bookmarks", "/notifications"])
    found.push(...(await violationsOn(page, path)));
  expect(found).toEqual([]);
});

test("filtered views name the unfiltered page as their address", async ({ page }) => {
  await page.goto("/timeline?q=x");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/timeline$/);
});

test.describe("counting", () => {
  // Exact totals, so only one project may visit these pages with these words.
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "shared totals"));

  test("counts a view and a search once; the Studio shows them", async ({ page }) => {
    const word = `launchword${Date.now().toString(36).replace(/\d/g, "x")}`;
    await page.goto(`/search?q=${word}`);
    await expect.poll(() => count("SEARCH_EMPTY", word)).toBe(1);
    await signUp(page, "Ana Lytics", "ADMINISTRATOR");
    await page.goto("/admin/analytics?days=7");
    const main = page.locator("#main");
    await expect(main.getByRole("heading", { name: "Page views per day" })).toBeVisible();
    await expect(main.getByRole("region", { name: "Searches that found nothing" })).toContainText(
      word,
    );
    const chart = main.getByRole("group", { name: /views per day/ });
    await chart.focus();
    await expect(main.getByRole("status")).toContainText(/: \d+ views$/);
    const last = await main.getByRole("status").textContent();
    await page.keyboard.press("ArrowLeft");
    await expect(main.getByRole("status")).not.toHaveText(last!);
  });

  test("does not count a browser that asks not to be tracked", async ({ browser, baseURL }) => {
    const word = `privateword${Date.now().toString(36).replace(/\d/g, "x")}`;
    const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "Sec-GPC": "1" } });
    const page = await context.newPage();
    const answered = page.waitForResponse("**/api/count");
    await page.goto(`/search?q=${word}`);
    expect((await answered).status()).toBe(204);
    expect(await count("SEARCH_EMPTY", word)).toBe(0);
    await context.close();
  });

  test("a reader cannot open the analytics", async ({ page }) => {
    await signUp(page, "Rita Reader", "EDITOR");
    await page.goto("/admin/analytics");
    await expect(page.locator("#main")).toContainText(/access/i);
    await expect(page.getByRole("heading", { name: "Page views per day" })).toHaveCount(0);
  });
});

test("a reader downloads their data, then deletes the account with their password", async ({
  page,
  request,
}) => {
  expect((await request.get("/api/me/export")).status()).toBe(401);
  const email = await signUp(page, "Dee Leter");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download my data" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("historyverse-my-data.json");

  await page.locator("summary", { hasText: "Delete my account" }).click();
  const form = page.getByRole("form", { name: "Delete account" });
  await form.getByRole("button").click();
  await expect(form.getByRole("alert")).toHaveText("Enter your password to confirm.");
  await form.getByLabel("Password").fill("not the password");
  await form.getByRole("checkbox").check();
  await form.getByRole("button").click();
  await expect(form.getByRole("alert")).toHaveText("That password is not right.");
  await form.getByLabel("Password").fill(PASSWORD);
  await form.getByRole("button").click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/profile");
  await expect(page).toHaveURL(/\/sign-in/);
  const left = await withTestClient((c) =>
    c.query(`SELECT 1 FROM "users" WHERE "email" = $1`, [email]),
  );
  expect(left.rowCount).toBe(0);
});
