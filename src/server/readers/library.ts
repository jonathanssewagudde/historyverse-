import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { hasPermission, type Role } from "@/lib/auth/roles";
import { articlePath } from "@/lib/content/paths";
import { recordAudit } from "@/server/audit";
import { slugify } from "@/server/sources/wikidata/mapper";

/**
 * A reader's own things: bookmarks, reading history, collections and followed topics. Every
 * function takes the signed-in reader and touches only their rows. Only published articles can be
 * saved, and one that is taken down later disappears from every list.
 */
type Reader = { id: string; email?: string | null; role: Role };

export class LibraryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LibraryError";
  }
}

const publicArticle = {
  status: { in: ["PUBLISHED", "UPDATED"] },
  deletedAt: null,
} satisfies Prisma.ArticleWhereInput;

const summary = {
  id: true,
  slug: true,
  template: true,
  title: true,
  summary: true,
  readingMinutes: true,
} as const;

export interface SavedArticle {
  id: string;
  title: string;
  summary: string | null;
  path: string;
  readingMinutes: number | null;
}

function toSaved(a: {
  id: string;
  slug: string;
  template: string;
  title: string;
  summary: string | null;
  readingMinutes: number | null;
}): SavedArticle[] {
  const path = articlePath(a.template, a.slug);
  return path
    ? [{ id: a.id, title: a.title, summary: a.summary, path, readingMinutes: a.readingMinutes }]
    : [];
}

async function requireArticle(db: PrismaClient, articleId: string) {
  const article = await db.article.findFirst({
    where: { id: articleId, ...publicArticle },
    select: { id: true },
  });
  if (!article) throw new LibraryError("Article not found.");
}

// ------------------------------------------------------------------------------ bookmarks

export async function setBookmark(
  db: PrismaClient,
  reader: Reader,
  articleId: string,
  saved: boolean,
) {
  if (!saved) {
    await db.bookmark.deleteMany({ where: { userId: reader.id, articleId } });
    return;
  }
  await requireArticle(db, articleId);
  await db.bookmark.upsert({
    where: { userId_articleId: { userId: reader.id, articleId } },
    create: { userId: reader.id, articleId },
    update: {},
  });
}

// ------------------------------------------------------------------------ reading history

/** Switching history off also deletes what was kept. */
export async function setKeepHistory(db: PrismaClient, reader: Reader, keep: boolean) {
  await db.$transaction([
    db.user.update({ where: { id: reader.id }, data: { keepReadingHistory: keep } }),
    ...(keep ? [] : [db.readingHistory.deleteMany({ where: { userId: reader.id } })]),
  ]);
}

export const clearHistory = (db: PrismaClient, reader: Reader) =>
  db.readingHistory.deleteMany({ where: { userId: reader.id } });

/** Record the furthest point reached. Does nothing unless the reader switched history on. */
export async function recordProgress(
  db: PrismaClient,
  reader: Reader,
  articleId: string,
  progress: number,
): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: reader.id },
    select: { keepReadingHistory: true },
  });
  if (!user?.keepReadingHistory) return false;
  await requireArticle(db, articleId);
  const value = Math.max(0, Math.min(100, Math.round(Number.isFinite(progress) ? progress : 0)));
  await db.readingHistory.upsert({
    where: { userId_articleId: { userId: reader.id, articleId } },
    create: { userId: reader.id, articleId, progress: value },
    update: { lastReadAt: new Date() },
  });
  // Reports can arrive out of order, so the database itself only ever lets the number grow.
  await db.readingHistory.updateMany({
    where: { userId: reader.id, articleId, progress: { lt: value } },
    data: { progress: value },
  });
  return true;
}

// ---------------------------------------------------------------------------- collections

const MAX_COLLECTIONS = 50;
const MAX_ITEMS = 200;

export async function createCollection(
  db: PrismaClient,
  reader: Reader,
  input: { title: string; description: string },
): Promise<string> {
  const title = input.title.trim().replace(/\s+/g, " ");
  const description = input.description.trim();
  if (title.length < 2 || title.length > 80)
    throw new LibraryError("Give the collection a name of 2 to 80 characters.");
  if (description.length > 500)
    throw new LibraryError("Keep the description under 500 characters.");
  const own = await db.collection.findMany({
    where: { userId: reader.id },
    select: { slug: true, title: true },
  });
  if (own.length >= MAX_COLLECTIONS)
    throw new LibraryError(`You can have up to ${MAX_COLLECTIONS} collections.`);
  if (own.some((c) => c.title.toLowerCase() === title.toLowerCase()))
    throw new LibraryError("You already have a collection with this name.");
  const base = slugify(title, "collection").slice(0, 70);
  let slug = base;
  for (let n = 2; own.some((c) => c.slug === slug); n++) slug = `${base}-${n}`;
  const { id } = await db.collection.create({
    data: { userId: reader.id, title, description: description || null, slug },
  });
  return id;
}

async function ownCollection(db: PrismaClient, reader: Reader, id: string) {
  const collection = await db.collection.findFirst({ where: { id, userId: reader.id } });
  if (!collection) throw new LibraryError("Collection not found.");
  return collection;
}

export async function deleteCollection(db: PrismaClient, reader: Reader, id: string) {
  await ownCollection(db, reader, id);
  await db.collection.delete({ where: { id } });
}

export async function setInCollection(
  db: PrismaClient,
  reader: Reader,
  id: string,
  articleId: string,
  included: boolean,
) {
  await ownCollection(db, reader, id);
  if (!included) {
    await db.collectionItem.deleteMany({ where: { collectionId: id, articleId } });
    return;
  }
  await requireArticle(db, articleId);
  const { _count, _max } = await db.collectionItem.aggregate({
    where: { collectionId: id },
    _count: true,
    _max: { position: true },
  });
  if (_count >= MAX_ITEMS)
    throw new LibraryError(`A collection holds up to ${MAX_ITEMS} articles.`);
  await db.collectionItem.upsert({
    where: { collectionId_articleId: { collectionId: id, articleId } },
    create: { collectionId: id, articleId, position: (_max.position ?? -1) + 1 },
    update: {},
  });
}

/** Showing a collection to everyone is publishing, so only editors can do it, with their own. */
export async function setCollectionPublic(
  db: PrismaClient,
  reader: Reader,
  id: string,
  isPublic: boolean,
) {
  const collection = await ownCollection(db, reader, id);
  // Taking one's own collection back is always allowed, also after a change of role.
  if (isPublic && !hasPermission(reader.role, "article:publish"))
    throw new LibraryError("Only editors can publish a collection.");
  await db.collection.update({ where: { id }, data: { isPublic } });
  await recordAudit({
    action: isPublic ? "collection.published" : "collection.unpublished",
    actor: reader,
    target: { type: "collection", id },
    metadata: { title: collection.title },
  });
}

const collectionItems = {
  where: { article: publicArticle },
  orderBy: { position: "asc" },
  include: { article: { select: summary } },
} satisfies Prisma.CollectionItemFindManyArgs;

export interface CollectionView {
  id: string;
  title: string;
  description: string | null;
  isPublic: boolean;
  own: boolean;
  articles: SavedArticle[];
}

const toCollection = (
  c: Prisma.CollectionGetPayload<{ include: { items: typeof collectionItems } }>,
  readerId: string | null,
): CollectionView => ({
  id: c.id,
  title: c.title,
  description: c.description,
  isPublic: c.isPublic,
  own: c.userId !== null && c.userId === readerId,
  articles: c.items.flatMap((i) => (i.article ? toSaved(i.article) : [])),
});

export async function listPublicCollections(db: PrismaClient): Promise<CollectionView[]> {
  const rows = await db.collection.findMany({
    where: { isPublic: true },
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { items: collectionItems },
  });
  return rows.map((c) => toCollection(c, null)).filter((c) => c.articles.length > 0);
}

/** A public collection, or the reader's own. Anything else does not exist for them. */
export async function getCollection(
  db: PrismaClient,
  readerId: string | null,
  id: string,
): Promise<CollectionView | null> {
  const row = await db.collection.findFirst({
    where: { id, OR: [{ isPublic: true }, ...(readerId ? [{ userId: readerId }] : [])] },
    include: { items: collectionItems },
  });
  return row ? toCollection(row, readerId) : null;
}

// --------------------------------------------------------------------------------- topics

export async function setFollow(
  db: PrismaClient,
  reader: Reader,
  categoryId: string,
  follow: boolean,
) {
  if (!follow) {
    await db.categoryFollow.deleteMany({ where: { userId: reader.id, categoryId } });
    return;
  }
  if (!(await db.category.findUnique({ where: { id: categoryId }, select: { id: true } })))
    throw new LibraryError("Topic not found.");
  await db.categoryFollow.upsert({
    where: { userId_categoryId: { userId: reader.id, categoryId } },
    create: { userId: reader.id, categoryId },
    update: {},
  });
}

// ---------------------------------------------------------------------------------- views

export async function getLibrary(db: PrismaClient, reader: Reader) {
  const [user, bookmarks, history, collections, topics] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: reader.id },
      select: { keepReadingHistory: true },
    }),
    db.bookmark.findMany({
      where: { userId: reader.id, article: publicArticle },
      orderBy: { createdAt: "desc" },
      include: { article: { select: summary } },
    }),
    db.readingHistory.findMany({
      where: { userId: reader.id, article: publicArticle },
      orderBy: { lastReadAt: "desc" },
      take: 50,
      include: { article: { select: summary } },
    }),
    db.collection.findMany({
      where: { userId: reader.id },
      orderBy: { updatedAt: "desc" },
      include: { items: collectionItems },
    }),
    db.category.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, followers: { where: { userId: reader.id } } },
    }),
  ]);
  return {
    keepHistory: user.keepReadingHistory,
    bookmarks: bookmarks.flatMap((b) => toSaved(b.article)),
    history: history.flatMap((h) =>
      toSaved(h.article).map((a) => ({
        ...a,
        progress: h.progress,
        lastReadAt: h.lastReadAt.toISOString(),
      })),
    ),
    collections: collections.map((c) => toCollection(c, reader.id)),
    topics: topics.map((t) => ({ id: t.id, name: t.name, followed: t.followers.length > 0 })),
  };
}

/** What the article page shows a signed-in reader. */
export async function getArticleReader(db: PrismaClient, reader: Reader, articleId: string) {
  const [user, bookmark, collections, topics] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: reader.id },
      select: { keepReadingHistory: true },
    }),
    db.bookmark.findUnique({ where: { userId_articleId: { userId: reader.id, articleId } } }),
    db.collection.findMany({
      where: { userId: reader.id },
      orderBy: { title: "asc" },
      select: { id: true, title: true, items: { where: { articleId }, select: { id: true } } },
    }),
    db.category.findMany({
      where: { articles: { some: { id: articleId } } },
      select: { id: true, name: true, followers: { where: { userId: reader.id } } },
    }),
  ]);
  return {
    saved: bookmark !== null,
    keepHistory: user.keepReadingHistory,
    collections: collections.map((c) => ({
      id: c.id,
      title: c.title,
      included: c.items.length > 0,
    })),
    topics: topics.map((t) => ({ id: t.id, name: t.name, followed: t.followers.length > 0 })),
  };
}
