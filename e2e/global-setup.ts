import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { migrateTestDatabase, truncateAll, withTestClient } from "../tests/support/database";
import { startFakeYouTube } from "../tests/support/fake-youtube";
import { testEnv, TEST_DATABASE_URL } from "../tests/support/test-env";

const MWANGA_KEY = "media/e2/e2e-king-mwanga-ii-buganda.jpg";
const MUTESA_KEY = "media/e2/e2e-restricted-licence.jpg";

/**
 * Start every e2e run from a migrated, empty test database with reference data, stand-ins for
 * imported Wikidata/Commons records, and the real Buganda article file loaded as a draft.
 */
export default async function globalSetup() {
  // A local stand-in for Google OAuth and YouTube (never the real services), for youtube.spec.ts.
  const youtube = await startFakeYouTube(Number(new URL(testEnv.YOUTUBE_TEST_ORIGIN).port));
  migrateTestDatabase();
  await truncateAll();
  const env = { ...process.env, ...testEnv, DATABASE_URL: TEST_DATABASE_URL };
  execFileSync("pnpm", ["db:seed"], { env, stdio: "pipe" });

  // One real image file in the test storage directory.
  const storage = path.resolve(testEnv.STORAGE_LOCAL_DIR);
  rmSync(storage, { recursive: true, force: true });
  mkdirSync(path.join(storage, path.dirname(MWANGA_KEY)), { recursive: true });
  copyFileSync("tests/fixtures/media/king-mwanga-ii-buganda.jpg", path.join(storage, MWANGA_KEY));
  // A stored file under a restrictive licence, to prove licensing (not storage) gates publication.
  copyFileSync("tests/fixtures/media/king-mwanga-ii-buganda.jpg", path.join(storage, MUTESA_KEY));

  await withTestClient(async (client) => {
    const entity = (id: string, kind: string, slug: string, name: string, qid: string) =>
      client.query(
        `INSERT INTO "entities" ("id","kind","slug","name","wikidataId","updatedAt") VALUES ($1,$2::"EntityKind",$3,$4,$5,now())`,
        [id, kind, slug, name, qid],
      );
    await entity("e2e-buganda", "KINGDOM", "buganda", "Buganda", "Q473748");
    await entity("e2e-uganda", "COUNTRY", "uganda", "Uganda", "Q1036");
    await client.query(
      `INSERT INTO "countries" ("entityId","continent","iso2") VALUES ('e2e-uganda','AFRICA','UG')`,
    );
    await entity("e2e-mutesa-i", "PERSON", "muteesa-i", "Muteesa I", "Q889311");

    const license = async (code: string) =>
      (
        await client.query<{ id: string }>(`SELECT "id" FROM "media_licenses" WHERE "code" = $1`, [
          code,
        ])
      ).rows[0]!.id;
    const media = (
      id: string,
      ref: string,
      licenseCode: Promise<string>,
      storageKey: string | null,
    ) =>
      licenseCode.then((licenseId) =>
        client.query(
          `INSERT INTO "media_assets" ("id","kind","title","sourceName","sourceRef","sourceUrl","attribution","licenseId","storageKey","mimeType","width","height","updatedAt")
           VALUES ($1,'UNCLASSIFIED',$2,'Wikimedia Commons',$3,$4,'Test attribution',$5,$6,'image/jpeg',480,480,now())`,
          [
            id,
            ref.replace("File:", "").replace(/\.[a-z]+$/i, ""),
            ref,
            `https://commons.wikimedia.org/wiki/${ref.replace(/ /g, "_")}`,
            licenseId,
            storageKey,
          ],
        ),
      );
    await media(
      "e2emediamwanga00000000001",
      "File:King Mwanga II Buganda.jpg",
      license("PD"),
      MWANGA_KEY,
    );
    // Non-commercial licence: must never be shown publicly.
    await media(
      "e2emediamutesa000000000001",
      "File:Mutesa I.jpg",
      license("CC-BY-NC-4.0"),
      MUTESA_KEY,
    );
  });

  // The real article plus the restricted picture, which must be withheld from readers.
  const article = JSON.parse(readFileSync("data/articles/buganda-kingdom.json", "utf8"));
  article.media.push({
    sourceRef: "File:Mutesa I.jpg",
    kind: "AUTHENTIC_PHOTO",
    altText: "Test picture under a restrictive licence.",
    caption: "Test picture under a restrictive licence.",
  });
  const articleFile = path.join(storage, "buganda-with-restricted-picture.json");
  writeFileSync(articleFile, JSON.stringify(article));
  execFileSync("pnpm", ["article:load", articleFile], {
    env,
    stdio: "pipe",
  });
  // Playwright calls this when the run ends.
  return () => youtube.close();
}
