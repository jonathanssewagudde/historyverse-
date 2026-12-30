import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { withTestClient } from "../tests/support/database";
import { FAKE_CHANNEL } from "../tests/support/fake-youtube";
import { testEnv, TEST_DATABASE_URL } from "../tests/support/test-env";

/**
 * YouTube, end to end in the browser: connect the channel, upload privately, approve the
 * release, and what readers then see. Google and YouTube are played by a local stand-in server
 * (tests/support/fake-youtube.ts, started in global-setup). No real YouTube call is made here.
 * Jobs are run with `pnpm job:run`, because no background worker runs during e2e.
 */
test.skip(({ isMobile }) => isMobile, "Studio flows run once, on desktop");
// One channel for the whole site: these tests must not run side by side.
test.describe.configure({ mode: "serial" });

const PASSWORD = "correct horse battery staple";
const STORAGE = path.resolve(testEnv.STORAGE_LOCAL_DIR);
const FAKE = testEnv.YOUTUBE_TEST_ORIGIN;
let counter = 0;

async function signUpAs(page: Page, testInfo: TestInfo, role: string, name: string) {
  counter += 1;
  const email = `yt-${testInfo.workerIndex}-${Date.now()}-${counter}@test.invalid`;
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

function store(key: string, from: string) {
  const full = path.join(STORAGE, key);
  mkdirSync(path.dirname(full), { recursive: true });
  copyFileSync(from, full);
}

const knobs = (values: Record<string, unknown>) =>
  fetch(`${FAKE}/__test/knobs`, { method: "POST", body: JSON.stringify(values) });
const onYouTube = async () =>
  (
    (await (await fetch(`${FAKE}/__test/state`)).json()) as {
      videos: {
        id: string;
        snippet: { title: string; description: string };
        status: Record<string, unknown>;
        bytes: number;
        captions: number;
        hasThumbnail: boolean;
      }[];
    }
  ).videos;

/** Run the newest queued job of a type for this documentary, as a worker would. */
async function runJob(type: "YOUTUBE_UPLOAD" | "PUBLISH", documentaryId: string) {
  const jobId = await withTestClient(
    async (c) =>
      (
        await c.query<{ id: string }>(
          `SELECT j."id" FROM "production_jobs" j
            WHERE j."type" = $1::"JobType" AND j."status" = 'QUEUED'
              AND j."input"->>'youtubeVideoId' IN (SELECT "id" FROM "youtube_videos" WHERE "documentaryId" = $2)
            ORDER BY j."createdAt" DESC LIMIT 1`,
          [type, documentaryId],
        )
      ).rows[0]!.id,
  );
  execFileSync("pnpm", ["-s", "job:run", jobId], {
    env: {
      ...process.env,
      ...testEnv,
      DATABASE_URL: TEST_DATABASE_URL,
      WIKIMEDIA_USER_AGENT: "HISTORYVERSE-tests/0 (tests@historyverse.invalid)",
    },
    stdio: "pipe",
  });
}

/**
 * A published article with a documentary whose approved script is rendered (a short FFmpeg test
 * pattern), with captions, a chosen thumbnail and a manifest that includes an AI reconstruction.
 */
async function seedFilm(tag: string) {
  const work = mkdtempSync(path.join(tmpdir(), "hv-e2e-youtube-"));
  const mp4 = path.join(work, "render.mp4");
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=320x180:rate=30:duration=2",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-shortest",
    "-movflags",
    "+faststart",
    mp4,
  ]);
  const srt = path.join(work, "c.srt");
  writeFileSync(srt, "1\n00:00:00,000 --> 00:00:02,000\nYtland lies on a great lake.\n");
  store(`renders/yt/${tag}.mp4`, mp4);
  store(`captions/yt/${tag}.srt`, srt);
  store(`media/yt/${tag}.jpg`, "tests/fixtures/media/king-mwanga-ii-buganda.jpg");
  store(`thumbnails/yt/${tag}.jpg`, "tests/fixtures/media/king-mwanga-ii-buganda.jpg");

  const ids = { doc: `ytdoc${tag}`, render: `ytrender${tag}`, article: `ytart${tag}` };
  const slug = `ytland-${tag}`;
  const title = `Ytland ${tag}`;
  const manifest = {
    documentary: `${title} on film`,
    script: { version: 1, approvedBy: null, approvedAt: null },
    render: { id: ids.render, format: "LANDSCAPE_1080P", width: 1920, height: 1080, seconds: 75 },
    containsAiReconstruction: true,
    images: [
      {
        title: `Engraving ${tag}`,
        kind: "Archival photograph",
        source: "Test archive",
        sourceUrl: null,
        license: "Public domain",
        attribution: "Public domain",
        scenes: [1, 2, 3],
      },
    ],
    narration: [1, 2, 3].map((scene) => ({
      scene,
      source: "UPLOADED_RECORDING",
      provider: "recording",
      voice: "Test speaker",
      voiceLicense: "Recorded by a test speaker; consent to publish confirmed",
    })),
    syntheticVoice: false,
    music: null,
    sources: [{ title: "A History of Ytland", url: null, scenes: [1, 2, 3] }],
    generatedAt: new Date().toISOString(),
  };
  await withTestClient(async (c) => {
    const pd = (
      await c.query<{ id: string }>(`SELECT "id" FROM "media_licenses" WHERE "code" = 'PD'`)
    ).rows[0]!.id;
    await c.query(
      `INSERT INTO "articles" ("id","slug","title","summary","template","status","publishedAt","updatedAt")
       VALUES ($1,$2,$3,'How Ytland grew on the shore of a great lake.','COUNTRY','PUBLISHED',now(),now())`,
      [ids.article, slug, title],
    );
    await c.query(
      `INSERT INTO "article_sections" ("id","articleId","position","kind","body","updatedAt")
       VALUES ($1,$2,0,'INTRODUCTION','Ytland lies on the shore of a great lake.',now())`,
      [`ytsec${tag}`, ids.article],
    );
    await c.query(
      `INSERT INTO "media_assets" ("id","kind","title","altText","sourceName","sourceRef","attribution","licenseId","storageKey","mimeType","reviewStatus","updatedAt")
       VALUES ($1,'AUTHENTIC_PHOTO',$2,'Engraving of a king','Test archive',$3,'Public domain','${pd}',$4,'image/jpeg','APPROVED',now())`,
      [`ytimg${tag}`, `Engraving ${tag}`, `ytref-${tag}`, `media/yt/${tag}.jpg`],
    );
    await c.query(
      `INSERT INTO "documentaries" ("id","slug","title","articleId","updatedAt") VALUES ($1,$2,$3,$4,now())`,
      [ids.doc, `yt-${tag}`, `${title} on film`, ids.article],
    );
    await c.query(
      `INSERT INTO "documentary_scripts" ("id","documentaryId","version","status","targetDurationSeconds","approvedAt","updatedAt")
       VALUES ($1,$2,1,'APPROVED',75,now(),now())`,
      [`ytscript${tag}`, ids.doc],
    );
    for (const [i, beat] of ["hook", "background", "conclusion"].entries()) {
      await c.query(
        `INSERT INTO "documentary_scenes" ("id","scriptId","position","beat","narration","durationSeconds","updatedAt")
         VALUES ($1,$2,$3,$4,'Ytland lies on a great lake.',25,now())`,
        [`ytscene${i}${tag}`, `ytscript${tag}`, i, beat],
      );
      await c.query(`INSERT INTO "scene_assets" ("sceneId","mediaId") VALUES ($1,$2)`, [
        `ytscene${i}${tag}`,
        `ytimg${tag}`,
      ]);
      await c.query(
        `INSERT INTO "voiceovers" ("id","scriptId","sceneId","source","provider","storageKey","mimeType","durationMs","voiceLicense","status")
         VALUES ($1,$2,$3,'UPLOADED_RECORDING','recording',$4,'audio/wav',24000,'Recorded by a test speaker; consent to publish confirmed','READY')`,
        [
          `yttake${i}${tag}`,
          `ytscript${tag}`,
          `ytscene${i}${tag}`,
          `voiceovers/yt/${tag}-${i}.wav`,
        ],
      );
    }
    await c.query(
      `INSERT INTO "video_renders" ("id","documentaryId","scriptId","format","width","height","status","progress","storageKey","bytes","durationSeconds","manifest","finishedAt")
       VALUES ($1,$2,$3,'LANDSCAPE_1080P',1920,1080,'SUCCEEDED',100,$4,$5,75,$6::jsonb,now())`,
      [
        ids.render,
        ids.doc,
        `ytscript${tag}`,
        `renders/yt/${tag}.mp4`,
        statSync(mp4).size,
        JSON.stringify(manifest),
      ],
    );
    await c.query(
      `INSERT INTO "video_assets" ("id","documentaryId","kind","title","storageKey","mimeType","language")
       VALUES ($1,$2,'SUBTITLES',$3,$4,'application/x-subrip','en')`,
      [
        `ytcaptions${tag}`,
        ids.doc,
        `Captions v1 (SRT, en) for render ${ids.render}`,
        `captions/yt/${tag}.srt`,
      ],
    );
    await c.query(
      `INSERT INTO "thumbnails" ("id","documentaryId","storageKey","headline","isSelected") VALUES ($1,$2,$3,'Ytland',true)`,
      [`ytthumb${tag}`, ids.doc, `thumbnails/yt/${tag}.jpg`],
    );
  });
  return { ...ids, slug, title, filmTitle: `${title} on film`, bytes: statSync(mp4).size };
}

test("only Super Administrators connect the channel; editors cannot open YouTube Studio", async ({
  page,
}, testInfo) => {
  await signUpAs(page, testInfo, "EDITOR", "Edith Editor");
  await page.goto("/admin/youtube");
  await expect(
    page.getByRole("heading", { name: /don't have access to this page/i }),
  ).toBeVisible();

  const adminPage = await page.context().browser()!.newPage();
  await signUpAs(adminPage, testInfo, "ADMINISTRATOR", "Ada Admin");
  await adminPage.goto("/admin/youtube");
  await expect(adminPage.getByRole("heading", { level: 1, name: "YouTube Studio" })).toBeVisible();
  await expect(adminPage.getByRole("note").filter({ hasText: "Test server." })).toContainText(
    "Nothing on this page is on YouTube.",
  );
  await expect(adminPage.getByRole("region", { name: "Channel" })).toContainText(
    /Super Administrators connect/,
  );
  await expect(adminPage.getByRole("button", { name: /Connect with Google/ })).toHaveCount(0);
  // The callback refuses anyone else, whatever the address says.
  await adminPage.goto("/api/youtube/oauth/callback?code=x&state=y");
  await expect(adminPage.locator("#main").getByRole("alert")).toHaveText(
    "Only Super Administrators connect the YouTube channel.",
  );
  await adminPage.close();
});

test("connect, upload privately, approve the release, take it down, disconnect", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const tag = `${testInfo.workerIndex}${Date.now()}`;
  const film = await seedFilm(tag);
  // Nothing left over from an earlier attempt.
  await withTestClient(async (c) => {
    await c.query(`DELETE FROM "youtube_videos"`);
    await c.query(`DELETE FROM "youtube_channels"`);
  });
  await signUpAs(page, testInfo, "SUPER_ADMINISTRATOR", "Olive Owner");
  await page.goto("/admin/youtube");
  const channel = page.getByRole("region", { name: "Channel" });
  await expect(channel).toContainText("No channel is connected");

  // An answer that did not start here is ignored.
  await page.goto("/api/youtube/oauth/callback?code=forged&state=forged");
  await expect(page).toHaveURL(/\/admin\/youtube\?youtube=state$/);
  await expect(page.locator("#main").getByRole("alert")).toContainText(
    "did not start in this browser",
  );

  // "Cancel" on Google's screen connects nothing.
  await knobs({ denyConsent: true });
  await channel.getByRole("button", { name: "Connect with Google" }).click();
  await expect(page).toHaveURL(/youtube=denied$/);
  await expect(page.locator("#main").getByRole("alert")).toContainText("access was not granted");
  await knobs({ denyConsent: false });

  // Consent: the stand-in answers like Google after "Allow".
  await channel.getByRole("button", { name: "Connect with Google" }).click();
  await expect(page).toHaveURL(/youtube=connected$/);
  await expect(
    page.getByRole("status").filter({ hasText: "The channel is connected." }),
  ).toBeVisible();
  await expect(channel).toContainText(FAKE_CHANNEL.title);
  await expect(channel).toContainText("Connected by Olive Owner");
  // Test videos never get links to youtube.com.
  await expect(page.locator('a[href*="youtube.com"]')).toHaveCount(0);

  // ---- Private upload ---------------------------------------------------------------------
  await page.getByRole("link", { name: film.filmTitle }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/documentaries/${film.doc}#youtube$`));
  const youtube = page.getByRole("region", { name: "YouTube", exact: true });
  await expect(youtube).toContainText(`Channel: ${FAKE_CHANNEL.title}`);
  await expect(
    youtube.getByRole("heading", { name: "Upload the 16:9 (YouTube) render" }),
  ).toBeVisible();
  await expect(youtube.getByRole("textbox", { name: "Title (16:9 (YouTube))" })).toHaveValue(
    film.filmTitle,
  );
  await expect(
    youtube.getByRole("textbox", { name: "Opening paragraph of the description" }),
  ).toHaveValue("How Ytland grew on the shore of a great lake.");
  // The tests run without a public address, which would end up in the description.
  await expect(youtube).toContainText("Set NEXT_PUBLIC_SITE_URL to the site's public address");
  await youtube.getByText("The full description, as proposed").click();
  const preview = youtube.locator("pre");
  await expect(preview).toContainText("00:00 Introduction\n00:25 Background\n00:50 Conclusion");
  await expect(preview).toContainText(`Read the full article, with its sources: `);
  await expect(preview).toContainText(`/countries/${film.slug}`);
  await expect(preview).toContainText(
    "This film contains AI-generated historical reconstructions.",
  );
  await expect(preview).toContainText(`• Engraving ${tag} — Archival photograph. Public domain.`);
  const disclose = youtube.getByRole("checkbox", { name: /altered or synthetic content/ });
  await expect(disclose).toBeChecked();
  await expect(disclose).toBeDisabled();
  await youtube.getByRole("textbox", { name: "Tags, separated by commas" }).fill("Ytland, history");
  await youtube.getByRole("button", { name: "Upload privately to YouTube" }).click();
  await expect(
    youtube.getByRole("status").filter({ hasText: "Private upload queued." }),
  ).toBeVisible();
  const video = youtube.getByRole("listitem", { name: "YouTube video 16:9 (YouTube)" });
  await expect(video).toContainText("waiting to upload");
  expect((await onYouTube()).filter((v) => v.snippet.title === film.filmTitle)).toHaveLength(0);

  await runJob("YOUTUBE_UPLOAD", film.doc);
  await page.reload();
  await expect(video).toContainText("private");
  await expect(video).toContainText("confirmed by YouTube");
  await expect(video).toContainText("captions added");
  await expect(video).toContainText("thumbnail set");
  await expect(video).toContainText("Altered content disclosed");
  const uploaded = (await onYouTube()).find((v) => v.snippet.title === film.filmTitle)!;
  expect(uploaded).toMatchObject({ bytes: film.bytes, captions: 1, hasThumbnail: true });
  expect(uploaded.status).toMatchObject({
    privacyStatus: "private",
    containsSyntheticMedia: true,
    selfDeclaredMadeForKids: false,
  });
  expect(uploaded.snippet.description).toContain("00:25 Background");
  await expect(video).toContainText(uploaded.id);
  // Readers see nothing yet.
  const reader = await page.context().browser()!.newContext();
  const readerPage = await reader.newPage();
  await readerPage.goto(`/countries/${film.slug}`);
  const section = readerPage.getByRole("region", { name: "Watch the HISTORYVERSE Documentary" });
  await expect(section).toContainText("No documentary yet");

  // ---- Approved release -------------------------------------------------------------------
  await video.getByRole("button", { name: "Check on YouTube" }).click();
  await expect(youtube.getByRole("status")).toContainText("YouTube reports: private, processed.");
  const release = video.getByRole("button", { name: "Approve and publish" });
  await release.click();
  await expect(video.getByRole("alert")).toContainText(
    "Confirm that you watched the private video",
  );
  expect((await onYouTube()).find((v) => v.id === uploaded.id)!.status.privacyStatus).toBe(
    "private",
  );
  await video.getByRole("checkbox", { name: /I watched the private video/ }).check();
  await release.click();
  await expect(youtube.getByRole("status").filter({ hasText: "Approved." })).toBeVisible();
  await runJob("PUBLISH", film.doc);
  await page.reload();
  await expect(video).toContainText("public");
  await expect(video).toContainText(/Released .* approved by Olive Owner/);
  expect((await onYouTube()).find((v) => v.id === uploaded.id)!.status).toMatchObject({
    privacyStatus: "public",
    containsSyntheticMedia: true,
  });

  // ---- What readers see -------------------------------------------------------------------
  await readerPage.reload();
  await expect(section.getByRole("button", { name: new RegExp(film.filmTitle) })).toBeDisabled();
  await expect(section).toContainText("Test video: not on YouTube.");
  await expect(section).toContainText(
    "This film contains AI-made reconstructions, labelled on screen.",
  );
  await expect(readerPage.locator("iframe")).toHaveCount(0);
  await readerPage.goto("/documentaries");
  const card = readerPage.getByRole("link", { name: new RegExp(film.filmTitle) });
  await expect(card).toHaveAttribute("href", `/countries/${film.slug}#documentary-title`);
  await readerPage.goto("/");
  await expect(
    readerPage.locator("#documentaries").getByRole("link", { name: new RegExp(film.filmTitle) }),
  ).toBeVisible();

  // ---- Takedown and disconnect ------------------------------------------------------------
  await video.getByRole("button", { name: "Make private again" }).click();
  await expect(youtube.getByRole("status")).toHaveText("The video is private again.");
  expect((await onYouTube()).find((v) => v.id === uploaded.id)!.status.privacyStatus).toBe(
    "private",
  );
  await readerPage.goto(`/countries/${film.slug}`);
  await expect(section).toContainText("No documentary yet");
  await readerPage.goto("/documentaries");
  await expect(readerPage.getByRole("link", { name: new RegExp(film.filmTitle) })).toHaveCount(0);
  await reader.close();

  await page.goto("/admin/youtube");
  await channel.getByRole("button", { name: "Disconnect and revoke access" }).click();
  await expect(channel.getByRole("status")).toHaveText(
    "Disconnected. The access was revoked at Google.",
  );
  await expect(channel).toContainText(
    `No channel is connected (“${FAKE_CHANNEL.title}” was disconnected)`,
  );
  // The audit log has the whole story, without any token.
  await page.goto("/admin/settings");
  const audit = page.locator("#main");
  for (const action of [
    "youtube.channel_connected",
    "youtube.upload_approved",
    "youtube.uploaded",
    "youtube.publication_approved",
    "youtube.published",
    "youtube.made_private",
    "youtube.channel_disconnected",
  ]) {
    await expect(audit).toContainText(action);
  }
  await expect(audit).not.toContainText(/access-[0-9a-f]{8}|refresh-[0-9a-f]{8}|upload_id/);
});

for (const theme of ["dark", "light"] as const) {
  test(`YouTube pages have no detectable accessibility violations (${theme})`, async ({
    page,
  }, testInfo) => {
    const tag = `axe${theme}${testInfo.workerIndex}${Date.now()}`;
    const film = await seedFilm(tag);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await signUpAs(page, testInfo, "SUPER_ADMINISTRATOR", "Axe Owner");
    for (const route of ["/admin/youtube", `/admin/documentaries/${film.doc}`, "/documentaries"]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
