import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/roles";
import { resolveCorrection, submitCorrection } from "@/server/admin/reviews";
import { loadArticle } from "@/server/content/load-article";
import { publishArticle, unpublishArticle } from "@/server/content/publish";
import { approveResearch, submitForReview } from "@/server/content/workflow";
import { getDb } from "@/server/db/client";
import {
  createCollection,
  deleteCollection,
  getArticleReader,
  getCollection,
  getLibrary,
  listPublicCollections,
  recordProgress,
  setBookmark,
  setCollectionPublic,
  setFollow,
  setInCollection,
  setKeepHistory,
} from "@/server/readers/library";
import { listNotifications, markAllRead, unreadCount } from "@/server/readers/notifications";

/** Bookmarks, history, collections, follows and notifications: whose they are, and who sees them. */
const buganda = JSON.parse(readFileSync("data/articles/buganda-kingdom.json", "utf8"));
const person = (id: string, role: Role) => ({ id, email: `${id}@rd.invalid`, role });
const ann = person("rd-ann", "USER");
const ben = person("rd-ben", "USER");
const editor = person("rd-editor", "EDITOR");
let db: PrismaClient;
let articleId: string;
let categoryId: string;

const publish = async () => {
  await submitForReview(db, editor, articleId);
  await approveResearch(db, editor, articleId);
  await publishArticle(db, editor, articleId);
};

beforeAll(async () => {
  db = getDb();
  for (const u of [ann, ben, editor])
    await db.user.create({ data: { id: u.id, name: u.id, email: u.email, role: u.role } });
  await db.entity.create({
    data: {
      wikidataId: "Q473748",
      kind: "KINGDOM",
      slug: "buganda",
      name: "Buganda",
      historicalState: { create: { polityType: "KINGDOM" } },
    },
  });
  ({ articleId } = await loadArticle(db, buganda));
  const [one, two] = await Promise.all(
    ["African kingdoms", "Great Lakes"].map((name, i) =>
      db.category.create({
        data: { slug: `rd-${i}`, name, articles: { connect: { id: articleId } } },
      }),
    ),
  );
  categoryId = one!.id;
  await setFollow(db, ann, one!.id, true);
  await setFollow(db, ann, two!.id, true);
});

afterAll(async () => {
  await db.$disconnect();
});

it("does not accept a draft anywhere", async () => {
  await expect(setBookmark(db, ann, articleId, true)).rejects.toThrow("not found");
  const id = await createCollection(db, ann, { title: "Drafts", description: "" });
  await expect(setInCollection(db, ann, id, articleId, true)).rejects.toThrow("not found");
  await deleteCollection(db, ann, id);
});

describe("with a published article", () => {
  beforeAll(publish);

  it("tells followers once, even with two followed topics and a republication", async () => {
    expect(await unreadCount(db, ann.id)).toBe(1);
    expect(await unreadCount(db, ben.id)).toBe(0);
    const [message] = await listNotifications(db, ann.id);
    expect(message).toMatchObject({ unread: true, href: "/kingdoms/buganda" });
    expect(message!.title).toMatch(/^New in African kingdoms: /);
    await unpublishArticle(db, editor, articleId, "check");
    expect((await listNotifications(db, ann.id))[0]!.href).toBeNull();
    await publish();
    expect(await unreadCount(db, ann.id)).toBe(1);
    await markAllRead(db, ben.id);
    expect(await unreadCount(db, ann.id)).toBe(1);
    await markAllRead(db, ann.id);
    expect(await unreadCount(db, ann.id)).toBe(0);
  });

  it("tells the reader who reported an error what was decided, and nobody else", async () => {
    const id = await submitCorrection(db, ben, {
      articleId,
      message: "The date in the second section looks wrong.",
      evidenceUrl: "",
    });
    await resolveCorrection(db, editor, id, "ACCEPTED", "Fixed, thank you.");
    expect((await listNotifications(db, ben.id))[0]).toMatchObject({
      body: "Fixed, thank you.",
      unread: true,
    });
    expect(await unreadCount(db, ann.id)).toBe(0);
  });

  it("keeps bookmarks per reader, and hides them while an article is down", async () => {
    await setBookmark(db, ann, articleId, true);
    await setBookmark(db, ann, articleId, true);
    expect((await getLibrary(db, ann)).bookmarks.map((b) => b.path)).toEqual(["/kingdoms/buganda"]);
    expect((await getLibrary(db, ben)).bookmarks).toEqual([]);
    await setBookmark(db, ben, articleId, false);
    expect((await getArticleReader(db, ann, articleId)).saved).toBe(true);
    await unpublishArticle(db, editor, articleId, "check");
    expect((await getLibrary(db, ann)).bookmarks).toEqual([]);
    await publish();
    expect((await getLibrary(db, ann)).bookmarks).toHaveLength(1);
  });

  it("keeps no reading history until it is switched on, and deletes it when switched off", async () => {
    expect(await recordProgress(db, ann, articleId, 50)).toBe(false);
    expect(await db.readingHistory.count()).toBe(0);
    await setKeepHistory(db, ann, true);
    for (const p of [25, 75, 50, 999, Number.NaN]) await recordProgress(db, ann, articleId, p);
    expect((await getLibrary(db, ann)).history[0]!.progress).toBe(100);
    await db.readingHistory.deleteMany();
    await Promise.all([0, 75, 25, 50].map((p) => recordProgress(db, ann, articleId, p)));
    expect((await getLibrary(db, ann)).history[0]!.progress).toBe(75);
    await setKeepHistory(db, ann, false);
    expect(await db.readingHistory.count()).toBe(0);
  });

  it("keeps a reader's collection private and out of other readers' hands", async () => {
    const input = { title: "My  Kingdoms", description: "" };
    const id = await createCollection(db, ann, input);
    await expect(createCollection(db, ann, input)).rejects.toThrow("already have");
    await expect(createCollection(db, ann, { title: "x", description: "" })).rejects.toThrow(
      "2 to 80",
    );
    await setInCollection(db, ann, id, articleId, true);
    await setInCollection(db, ann, id, articleId, true);
    expect((await getCollection(db, ann.id, id))!.articles).toHaveLength(1);
    expect(await getCollection(db, ben.id, id)).toBeNull();
    expect(await getCollection(db, null, id)).toBeNull();
    for (const attempt of [
      () => deleteCollection(db, ben, id),
      () => setInCollection(db, ben, id, articleId, false),
      () => setCollectionPublic(db, editor, id, true),
    ])
      await expect(attempt()).rejects.toThrow("not found");
    await expect(setCollectionPublic(db, ann, id, true)).rejects.toThrow("Only editors");
    expect(await listPublicCollections(db)).toEqual([]);
  });

  it("lets an editor publish their own collection, and records it", async () => {
    const id = await createCollection(db, editor, { title: "Start here", description: "Picks" });
    await setInCollection(db, editor, id, articleId, true);
    await setCollectionPublic(db, editor, id, true);
    expect((await listPublicCollections(db)).map((c) => [c.title, c.own])).toEqual([
      ["Start here", false],
    ]);
    expect(await getCollection(db, null, id)).toMatchObject({ own: false });
    // Someone who is no longer an editor can still take their own collection back.
    await setCollectionPublic(db, { ...editor, role: "USER" }, id, false);
    expect(await listPublicCollections(db)).toEqual([]);
    expect(await db.auditLog.count({ where: { action: { startsWith: "collection." } } })).toBe(2);
  });

  it("follows and unfollows a topic", async () => {
    await setFollow(db, ben, categoryId, true);
    const followed = async () =>
      (await getArticleReader(db, ben, articleId)).topics.find((t) => t.id === categoryId)!
        .followed;
    expect(await followed()).toBe(true);
    await setFollow(db, ben, categoryId, false);
    expect(await followed()).toBe(false);
    await expect(setFollow(db, ben, "nope", true)).rejects.toThrow("not found");
  });
});
