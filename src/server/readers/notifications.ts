import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { articlePath } from "@/lib/content/paths";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Tell everyone who follows one of the article's topics, once per article: following two of its
 * topics, or a later republication, does not repeat the message.
 */
export async function notifyFollowers(db: Db, article: { id: string; title: string }) {
  const [follows, told] = await Promise.all([
    db.categoryFollow.findMany({
      where: { category: { articles: { some: { id: article.id } } } },
      select: { userId: true, category: { select: { name: true } } },
      orderBy: { category: { name: "asc" } },
    }),
    db.notification.findMany({
      where: { type: "NEW_ARTICLE", articleId: article.id },
      select: { userId: true },
    }),
  ]);
  const done = new Set(told.map((n) => n.userId));
  const data = follows.flatMap((f) => {
    if (done.has(f.userId)) return [];
    done.add(f.userId);
    return {
      userId: f.userId,
      type: "NEW_ARTICLE" as const,
      title: `New in ${f.category.name}: ${article.title}`,
      articleId: article.id,
    };
  });
  if (data.length > 0) await db.notification.createMany({ data });
  return data.length;
}

/** The reader who reported an error learns what the editors decided. */
export async function notifyCorrectionResolved(
  db: Db,
  input: { userId: string; articleId: string; status: string; note: string },
) {
  await db.notification.create({
    data: {
      userId: input.userId,
      type: "CORRECTION_RESOLVED",
      title:
        input.status === "ACCEPTED"
          ? "Your error report was accepted. Thank you!"
          : "Your error report was reviewed",
      body: input.note,
      articleId: input.articleId,
    },
  });
}

export async function listNotifications(db: PrismaClient, userId: string) {
  const rows = await db.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      article: { select: { slug: true, template: true, status: true, deletedAt: true } },
    },
  });
  return rows.map(({ article, ...n }) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    unread: n.readAt === null,
    createdAt: n.createdAt.toISOString(),
    // An article that was taken down since is not linked.
    href:
      article && !article.deletedAt && ["PUBLISHED", "UPDATED"].includes(article.status)
        ? articlePath(article.template, article.slug)
        : null,
  }));
}

export const unreadCount = (db: PrismaClient, userId: string) =>
  db.notification.count({ where: { userId, readAt: null } });

export const markAllRead = (db: PrismaClient, userId: string) =>
  db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
