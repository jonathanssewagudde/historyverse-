import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { withTestClient } from "../tests/support/database";

/**
 * From a fact typed into the Timeline Manager to what readers see on the timeline, map and family
 * trees. Uses its own invented kingdom ("Tlland"), so it runs beside the other tests.
 */
test.skip(({ isMobile }) => isMobile, "Studio flows run once, on desktop");

const PASSWORD = "correct horse battery staple";
let counter = 0;

async function signUpAs(page: Page, testInfo: TestInfo, role: string, name: string) {
  counter += 1;
  const email = `tl-${testInfo.workerIndex}-${Date.now()}-${counter}@test.invalid`;
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await withTestClient((c) =>
    c.query(`UPDATE "users" SET "role" = $2::"UserRole" WHERE "email" = $1`, [email, role]),
  );
}

/** A kingdom, its capital with an unverified position, and a father and son who both ruled. */
async function seedKingdom(tag: string) {
  const id = (kind: string) => `tl${kind}${tag}`;
  const realm = `Tlland ${tag}`;
  await withTestClient(async (c) => {
    const entity = (key: string, kind: string, name: string) =>
      c.query(
        `INSERT INTO "entities" ("id","kind","slug","name","updatedAt") VALUES ($1,$2::"EntityKind",$3,$4,now())`,
        [id(key), kind, `${key}-${tag}`, name],
      );
    await entity("realm", "KINGDOM", realm);
    await entity("capital", "LOCATION", `Tltown ${tag}`);
    await entity("father", "PERSON", `Old King ${tag}`);
    await entity("son", "PERSON", `Young King ${tag}`);
    await c.query(
      `INSERT INTO "historical_states" ("entityId","polityType") VALUES ($1,'KINGDOM')`,
      [id("realm")],
    );
    await c.query(`INSERT INTO "locations" ("entityId","type") VALUES ($1,'CITY')`, [
      id("capital"),
    ]);
    for (const [person, year] of [
      ["father", 1850],
      ["son", 1880],
    ] as const) {
      const date = `tldeath${person}${tag}`;
      await c.query(
        `INSERT INTO "historical_dates" ("id","year","precision","sortKey") VALUES ($1,$2,'YEAR',$3)`,
        [date, year, year * 10_000 + 101],
      );
      await c.query(`UPDATE "entities" SET "endDateId" = $2 WHERE "id" = $1`, [id(person), date]);
      await c.query(`INSERT INTO "historical_people" ("entityId","occupations") VALUES ($1,'{}')`, [
        id(person),
      ]);
    }
    await c.query(
      `INSERT INTO "political_offices" ("id","slug","name","type","updatedAt") VALUES ($1,$2,$3,'OTHER',now())`,
      [id("office"), `office-${tag}`, `King of ${realm}`],
    );
    await c.query(
      `INSERT INTO "sources" ("id","type","title","updatedAt") VALUES ($1,'BOOK',$2,now())`,
      [id("source"), `Annals of ${realm}`],
    );
  });
  return {
    realm,
    slug: `realm-${tag}`,
    tag,
    office: `King of ${realm}`,
    source: `Annals of ${realm}`,
  };
}

test("facts are added with a source, verified by an editor, and only then public", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const k = await seedKingdom(`${testInfo.workerIndex}${Date.now()}`);
  const reader = await page.context().browser()!.newContext();
  const pub = await reader.newPage();

  // A researcher adds an event. It needs a readable date and a source.
  await signUpAs(page, testInfo, "RESEARCHER", "Rita Researcher");
  await page.goto("/admin/timelines");
  await page.getByText("Add an event", { exact: true }).first().click();
  const event = `The great council of ${k.realm}`;
  await page.getByRole("textbox", { name: "What happened" }).fill(event);
  await page.getByRole("textbox", { name: "Date" }).fill("sometime");
  await page
    .getByRole("combobox", { name: "Part of the story of" })
    .selectOption({ label: k.realm });
  await page.getByRole("combobox", { name: "Where" }).selectOption({ label: `Tltown ${k.tag}` });
  const add = page.getByRole("button", { name: "Add an event" });
  await add.click();
  const main = page.locator("#main");
  await expect(main.getByRole("alert")).toContainText("could not be read");
  await page.getByRole("textbox", { name: "Date" }).fill("c. 1845");
  await add.click();
  await expect(main.getByRole("alert")).toContainText("Choose the source");
  await page.getByRole("combobox", { name: "Source" }).selectOption({ label: k.source });
  await add.click();
  await expect(main.getByRole("status")).toContainText("An editor checks it against its source");
  await expect(main).toContainText("Editors verify facts.");
  await expect(page.getByRole("button", { name: `Verify: ${event}` })).toHaveCount(0);
  await pub.goto(`/timeline?about=${k.slug}`);
  await expect(pub.getByRole("heading", { name: "No verified dates here yet" })).toBeVisible();

  // An editor verifies it.
  await page.context().clearCookies();
  await signUpAs(page, testInfo, "EDITOR", "Eve Editor");
  await page.goto(`/admin/timelines?view=dates&q=${encodeURIComponent(k.realm)}`);
  await page.getByRole("button", { name: `Verify: ${event}` }).click();
  await expect(main.getByRole("status")).toHaveText("Verified. Readers can see it now.");
  await pub.reload();
  await expect(pub.getByRole("heading", { level: 1 })).toHaveText(`Timeline of ${k.realm}`);
  const item = pub.getByRole("listitem").filter({ hasText: event });
  await expect(item).toContainText("c. 1845");
  await expect(item).toContainText(`Source: ${k.source}`);
  await expect(pub.getByRole("region", { name: /Drawn timeline of 1 dates/ })).toBeVisible();

  // Reigns: assign the office to the kingdom, add one, verify it.
  await page.goto("/admin/timelines?view=reigns");
  await page
    .getByRole("combobox", { name: `State of the office “${k.office}”` })
    .selectOption({ label: k.realm });
  await page.getByRole("button", { name: `Save the office “${k.office}”` }).click();
  await expect(main).toContainText(`${k.office} · 0 holders · ${k.realm}`);
  await page.getByText("Add a reign or term", { exact: true }).first().click();
  await page
    .getByRole("combobox", { name: "Person", exact: true })
    .selectOption({ label: `Young King ${k.tag}` });
  await page
    .getByRole("combobox", { name: "Office", exact: true })
    .selectOption({ label: `${k.office} (${k.realm})` });
  await page.getByRole("textbox", { name: "From" }).fill("1850");
  await page.getByRole("textbox", { name: "To" }).fill("1880");
  await page.getByRole("combobox", { name: "Source" }).selectOption({ label: k.source });
  await page.getByRole("button", { name: "Add a reign or term" }).click();
  await page
    .getByRole("button", { name: `Verify: Young King ${k.tag}: ${k.office} (1850 – 1880).` })
    .click();
  await expect(main.getByRole("status")).toHaveText("Verified. Readers can see it now.");

  // A family link, "probable": drawn dashed and said in words.
  await page.goto("/admin/timelines?view=family");
  await page.getByText("Add a family link", { exact: true }).first().click();
  await page
    .getByRole("combobox", { name: "First person" })
    .selectOption({ label: `Old King ${k.tag}` });
  await page
    .getByRole("combobox", { name: "Second person" })
    .selectOption({ label: `Young King ${k.tag}` });
  await page.getByRole("combobox", { name: "How certain is it?" }).selectOption("PROBABLE");
  await page.getByRole("combobox", { name: "Source" }).selectOption({ label: k.source });
  await page.getByRole("button", { name: "Add a family link" }).click();
  await page
    .getByRole("button", { name: `Verify: Old King ${k.tag} is a parent of Young King ${k.tag}.` })
    .click();
  await expect(main.getByRole("status")).toHaveText("Verified. Readers can see it now.");
  await pub.goto(`/family-trees/${k.slug}`);
  await expect(pub.getByRole("region", { name: k.office })).toContainText("1850 – 1880");
  const group = pub.getByRole("region", { name: /Family group 1: 2 people/ });
  await expect(group).toContainText(`Old King ${k.tag}`);
  await expect(group.locator("path[stroke-dasharray]")).toHaveCount(1);
  await expect(pub.getByRole("region", { name: "The same links in words" })).toContainText(
    `Old King ${k.tag} parent of Young King ${k.tag}`,
  );

  // A position puts the capital, and the event there, on the map.
  await page.goto("/admin/timelines?view=places");
  await page.getByText("Add a position", { exact: true }).first().click();
  await page
    .getByRole("combobox", { name: "Place or state" })
    .selectOption({ label: `Tltown ${k.tag}` });
  await page.getByRole("textbox", { name: "Latitude" }).fill("0.5");
  await page.getByRole("textbox", { name: "Longitude" }).fill("32.5");
  await page.getByRole("combobox", { name: "Source" }).selectOption({ label: k.source });
  await page.getByRole("button", { name: "Add a position" }).click();
  await page.getByRole("button", { name: new RegExp(`Verify: Tltown ${k.tag}`) }).click();
  await expect(main.getByRole("status")).toHaveText("Verified. Readers can see it now.");

  // A border file: licensed, dated, approved separately.
  await page.goto("/admin/timelines?view=borders");
  await page.getByText("Add a border file", { exact: true }).first().click();
  await page.getByRole("combobox", { name: "State" }).selectOption({ label: k.realm });
  await page.getByRole("textbox", { name: "What it shows" }).fill("Extent around 1860");
  await page
    .getByLabel(/GeoJSON file/)
    .filter({ visible: true })
    .setInputFiles({
      name: "extent.geojson",
      mimeType: "application/geo+json",
      buffer: Buffer.from(
        JSON.stringify({
          type: "Polygon",
          coordinates: [
            [
              [32, 0],
              [33, 0],
              [33, 1],
              [32, 1],
              [32, 0],
            ],
          ],
        }),
      ),
    });
  await page.getByRole("textbox", { name: "From" }).fill("1855");
  await page.getByRole("textbox", { name: "To", exact: true }).fill("1870");
  await page.getByRole("textbox", { name: "Dataset or atlas" }).fill("Test atlas");
  await page.getByRole("combobox", { name: "Licence" }).selectOption({ label: "Public domain" });
  await page.getByRole("textbox", { name: "Attribution" }).fill("Test atlas, plate 1");
  await page.getByRole("button", { name: "Add a border file" }).click();
  await expect(main.getByRole("status")).toContainText("An editor approves it");
  await page
    .getByRole("button", { name: `Approve for the map: ${k.realm}, Extent around 1860` })
    .click();
  await expect(main.getByRole("status")).toHaveText("Approved. It is on the map now.");

  await pub.goto("/map");
  const list = pub.getByRole("region", { name: /^On the map/ });
  const town = list.getByRole("button", { name: new RegExp(`Tltown ${k.tag}`) });
  const council = list.getByRole("button", { name: new RegExp(event) });
  const extent = list.getByRole("button", { name: new RegExp(`${k.realm}: Extent around 1860`) });
  await expect(town).toBeVisible();
  await expect(council).toBeVisible();
  // The map itself is drawn (Chromium renders WebGL in software here).
  await expect(pub.getByRole("application", { name: /^Map/ })).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );
  await expect(pub.locator(".history-marker", { hasText: `Tltown ${k.tag}` })).toBeVisible();
  await extent.click();
  await expect(pub.getByRole("status").filter({ hasText: "Test atlas" })).toContainText(
    "This outline is approximate.",
  );
  // The year decides what is shown; the undated town stays.
  const year = pub.getByRole("slider", { name: "Year" });
  await year.fill("1860");
  await expect(extent).toBeVisible();
  await expect(council).toHaveCount(0);
  await year.fill("1845");
  await expect(council).toBeVisible();
  await expect(extent).toHaveCount(0);
  await expect(town).toBeVisible();
  await reader.close();
});

test("readers cannot open the Timeline Manager; unknown trees are not found", async ({
  page,
}, testInfo) => {
  await signUpAs(page, testInfo, "USER", "Rob Reader");
  await page.goto("/admin/timelines");
  await expect(
    page.getByRole("heading", { name: /don't have access to the Studio/i }),
  ).toBeVisible();
  await page.goto("/family-trees/nowhere-at-all");
  await expect(page.getByRole("heading", { name: /Rulers and families/ })).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test(`timeline, map and tree pages have no detectable accessibility violations (${theme})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    const k = await seedKingdom(`axe${theme}${testInfo.workerIndex}${Date.now()}`);
    // Everything verified at once, straight in the database.
    await withTestClient(async (c) => {
      const user = `tluser${k.tag}`;
      await c.query(
        `INSERT INTO "users" ("id","name","email","role","updatedAt") VALUES ($1,'V',$2,'EDITOR',now())`,
        [user, `${user}@test.invalid`],
      );
      const claim = async (
        key: string,
        entity: string,
        property: string,
        value: string | null,
        date: string | null,
      ) => {
        await c.query(
          `INSERT INTO "historical_claims" ("id","statement","property","entityId","value","dateId","verification","verifiedById","verifiedAt","updatedAt")
           VALUES ($1,'Test','${property}',$2,$3::jsonb,$4,'VERIFIED',$5,now(),now())`,
          [`tlc${key}${k.tag}`, `tl${entity}${k.tag}`, value, date, user],
        );
        await c.query(`INSERT INTO "citations" ("id","sourceId","claimId") VALUES ($1,$2,$3)`, [
          `tlct${key}${k.tag}`,
          `tlsource${k.tag}`,
          `tlc${key}${k.tag}`,
        ]);
      };
      await claim("pos", "capital", "P625", '{"latitude":0.5,"longitude":32.5}', null);
      await claim("death", "father", "P570", null, `tldeathfather${k.tag}`);
      await claim("reign", "son", "reign", null, null);
      await claim("kin", "son", "family-link", null, null);
      await c.query(`UPDATE "political_offices" SET "jurisdictionId" = $2 WHERE "id" = $1`, [
        `tloffice${k.tag}`,
        `tlrealm${k.tag}`,
      ]);
      await c.query(
        `INSERT INTO "leadership_terms" ("id","personId","officeId","certainty","claimId","updatedAt") VALUES ($1,$2,$3,'PROBABLE',$4,now())`,
        [`tlt${k.tag}`, `tlson${k.tag}`, `tloffice${k.tag}`, `tlcreign${k.tag}`],
      );
      await c.query(
        `INSERT INTO "royal_relationships" ("id","fromId","toId","type","certainty","claimId") VALUES ($1,$2,$3,'PARENT_OF','DISPUTED',$4)`,
        [`tlk${k.tag}`, `tlfather${k.tag}`, `tlson${k.tag}`, `tlckin${k.tag}`],
      );
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await signUpAs(page, testInfo, "EDITOR", "Axe Editor");
    for (const route of [
      "/timeline",
      `/family-trees/${k.slug}`,
      "/family-trees",
      "/map",
      "/admin/timelines",
      "/admin/timelines?view=reigns",
      "/admin/timelines?view=borders",
    ]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (route === "/map") {
        await expect(page.getByRole("application", { name: /^Map/ })).toHaveAttribute(
          "data-ready",
          "true",
          {
            timeout: 20_000,
          },
        );
      }
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        results.violations.map((v) => ({
          route,
          id: v.id,
          nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
        })),
      ).toEqual([]);
    }
  });
}
