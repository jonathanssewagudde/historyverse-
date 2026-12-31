import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Ask History, Today in History, quiz, library and languages, for visitors. */
const PAGES = ["/ask-history", "/today-in-history?date=10-09", "/quiz", "/collections"];

test("a question nothing covers gets an honest answer, and the address does not contain it", async ({
  page,
}) => {
  await page.goto("/ask-history");
  const main = page.locator("#main");
  await main.getByLabel("Your question").fill("Who invented the telephone?");
  await main.getByRole("button", { name: "Ask" }).click();
  await expect(
    main.getByRole("heading", { name: "We have nothing sourced on this yet" }),
  ).toBeVisible();
  await expect(main.getByLabel("Your question")).toHaveValue("Who invented the telephone?");
  expect(page.url()).toMatch(/\/ask-history$/);
});

test("Today in History shows the visitor's date and lets them choose another", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-03-07T12:00:00"));
  await page.goto("/");
  await expect(page.getByTestId("today-date")).toHaveText("7 March");
  await expect(page.getByText("Nothing verified for 7 March yet")).toBeVisible();
  await page.goto("/today-in-history");
  await expect(page.getByText("Nothing verified for 7 March yet")).toBeVisible();
  await page.getByRole("combobox", { name: "Day" }).selectOption("30");
  await page.getByRole("combobox", { name: "Month" }).selectOption("February");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.locator("#main").getByText("That day does not exist.")).toBeVisible();
  await page.getByRole("combobox", { name: "Day" }).selectOption("29");
  await page.getByRole("combobox", { name: "Month" }).selectOption("February");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("29 February");
  await expect(page.getByRole("combobox", { name: "Month" })).toHaveValue("2");
});

test("personal pages ask visitors to sign in and return there", async ({ page }) => {
  for (const path of ["/bookmarks", "/notifications"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(path)}$`));
  }
  const secret = await page.goto("/collections/not-a-collection");
  expect(secret?.ok() || secret?.status() === 404).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page is lost to history");
  await expect(page.getByRole("main")).toHaveCount(1);
});

test("menus change language, say what is not translated, and remember the choice", async ({
  page,
  isMobile,
}) => {
  await page.goto("/ask-history");
  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Language").selectOption("ar");
    await expect(dialog.getByText("الخط الزمني")).toBeVisible();
    await expect(dialog.getByText("المقالات بالإنجليزية", { exact: false })).toBeVisible();
    await page.keyboard.press("Escape");
  } else {
    await page.getByRole("button", { name: "Language" }).click();
    await page.getByRole("menuitem", { name: "العربية" }).click();
  }
  const ask = page.locator("#main").getByRole("button", { name: "اسأل" });
  await expect(ask).toBeVisible();
  await expect(ask.locator("span")).toHaveAttribute("lang", "ar");
  await expect(ask.locator("span")).toHaveAttribute("dir", "rtl");
  // The page's own text stays English, and is still marked as English.
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ask History");
  await page.reload();
  await expect(ask).toBeVisible();
});

/** The menus must also fit in the fallback font, which readers see until the site's own arrives. */
for (const fonts of ["web fonts", "fallback fonts"]) {
  test(`the header fits in every language (${fonts})`, async ({ page, isMobile }) => {
    if (fonts === "fallback fonts") await page.route(/\.woff2/, (route) => route.abort());
    await page.goto("/quiz");
    const widths = isMobile ? [320] : [1024, 1280, 1328];
    for (const locale of ["en", "fr", "es", "ar", "pt", "sw", "de", "zh", "hi"]) {
      await page.evaluate((l) => localStorage.setItem("hv-locale", l), locale);
      await page.reload();
      const sample = page.locator("header [lang]").first();
      if (locale !== "en") await expect(sample).toHaveAttribute("lang", locale);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 720 });
        const { spare, ...problems } = await page.evaluate(async () => {
          await document.fonts.ready;
          const bar = document.querySelector("header > div")!;
          const out = document.documentElement.scrollWidth > document.documentElement.clientWidth;
          const nav = bar.querySelector("nav")!.getBoundingClientRect();
          const tools = bar.lastElementChild!.getBoundingClientRect();
          const lines = [...bar.querySelectorAll("nav a")].map(
            (a) => a.getBoundingClientRect().height,
          );
          return {
            spare: nav.width > 0 ? tools.left - nav.right : Infinity,
            out,
            overlap: nav.width > 0 && nav.right > tools.left,
            wrapped: lines.some((h) => h > 40),
            clipped: tools.right > bar.getBoundingClientRect().right,
          };
        });
        expect(problems, `${locale} at ${width}px`).toEqual({
          out: false,
          overlap: false,
          wrapped: false,
          clipped: false,
        });
        // Text is a little wider on some computers: the flex gap (16px) and some room must be left.
        expect(spare, `${locale} at ${width}px`).toBeGreaterThanOrEqual(
          fonts === "web fonts" ? 24 : 16,
        );
      }
    }
  });
}

for (const theme of ["dark", "light"] as const) {
  test(`the new pages have no detectable accessibility violations (${theme})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator("#main [aria-busy=true]")).toHaveCount(0);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        results.violations.map((v) => ({
          path,
          id: v.id,
          nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
        })),
      ).toEqual([]);
    }
  });
}
