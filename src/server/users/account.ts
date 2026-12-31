import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";

/** Whether the account signs in with a password, which then has to confirm its deletion. */
export async function usesPassword(db: PrismaClient, userId: string): Promise<boolean> {
  return (await db.account.count({ where: { userId, password: { not: null } } })) > 0;
}

/** Why an account cannot be deleted right now, or null. */
export async function deletionBlocker(db: PrismaClient, userId: string): Promise<string | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "SUPER_ADMINISTRATOR") return null;
  const others = await db.user.count({
    where: { role: "SUPER_ADMINISTRATOR", id: { not: userId } },
  });
  return others > 0
    ? null
    : "You are the last Super Administrator. Make someone else one before deleting this account.";
}

/** Everything kept about a reader, for them to download. No tokens, hashes or other people. */
export async function exportAccount(db: PrismaClient, userId: string) {
  const article = { select: { title: true, slug: true } } as const;
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      bio: true,
      locale: true,
      keepReadingHistory: true,
      createdAt: true,
      updatedAt: true,
      accounts: { select: { providerId: true, createdAt: true } },
      sessions: {
        select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true },
        orderBy: { createdAt: "desc" },
      },
      bookmarks: { select: { createdAt: true, article } },
      readingHistory: { select: { progress: true, lastReadAt: true, article } },
      collections: {
        select: {
          title: true,
          description: true,
          isPublic: true,
          createdAt: true,
          items: { select: { note: true, article }, orderBy: { position: "asc" } },
        },
      },
      categoryFollows: { select: { createdAt: true, category: { select: { name: true } } } },
      notifications: { select: { title: true, body: true, createdAt: true, readAt: true } },
      correctionRequests: {
        select: {
          message: true,
          evidenceUrl: true,
          status: true,
          resolution: true,
          createdAt: true,
          article,
        },
      },
    },
  });
  const activity = await db.auditLog.findMany({
    where: { actorId: userId },
    select: { action: true, createdAt: true, ipAddress: true, userAgent: true },
    orderBy: { createdAt: "desc" },
  });
  return { exportedAt: new Date().toISOString(), account: user, activity };
}
