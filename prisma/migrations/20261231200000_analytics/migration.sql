-- CreateEnum
CREATE TYPE "CountKind" AS ENUM ('VIEW', 'REFERRER', 'SEARCH', 'SEARCH_EMPTY', 'ASK', 'ERROR');

-- CreateTable
CREATE TABLE "daily_counts" (
    "day" DATE NOT NULL,
    "kind" "CountKind" NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "daily_counts_pkey" PRIMARY KEY ("day","kind","key")
);

-- CreateIndex
CREATE INDEX "daily_counts_kind_day_idx" ON "daily_counts"("kind", "day");


-- Hand-written integrity rules
ALTER TABLE "daily_counts" ADD CONSTRAINT "daily_counts_values_check"
  CHECK ("count" >= 0 AND length("key") BETWEEN 1 AND 200);
