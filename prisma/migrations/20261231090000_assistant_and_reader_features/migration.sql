-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('NEW_ARTICLE', 'CORRECTION_RESOLVED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "keepReadingHistory" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "articleId" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_usage" (
    "id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "estimateUsd" DECIMAL(10,6) NOT NULL,
    "actualUsd" DECIMAL(10,6),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_passages" (
    "id" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "sectionId" TEXT,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "heading" TEXT,
    "path" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "searchVector" tsvector,

    CONSTRAINT "search_passages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_userId_readAt_createdAt_idx" ON "notifications"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "assistant_usage_createdAt_idx" ON "assistant_usage"("createdAt");

-- CreateIndex
CREATE INDEX "search_passages_vector_idx" ON "search_passages" USING GIN ("searchVector");

-- CreateIndex
CREATE UNIQUE INDEX "search_passages_articleId_position_key" ON "search_passages"("articleId", "position");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_passages" ADD CONSTRAINT "search_passages_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written integrity rules
ALTER TABLE "assistant_usage" ADD CONSTRAINT "assistant_usage_cost_check"
  CHECK ("estimateUsd" >= 0 AND ("actualUsd" IS NULL OR "actualUsd" >= 0) AND (("actualUsd" IS NULL) = ("settledAt" IS NULL)));
