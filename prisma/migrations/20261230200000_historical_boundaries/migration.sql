-- CreateTable
CREATE TABLE "historical_boundaries" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "geometry" JSONB NOT NULL,
    "startDateId" TEXT,
    "endDateId" TEXT,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "attribution" TEXT NOT NULL,
    "licenseId" TEXT NOT NULL,
    "approximate" BOOLEAN NOT NULL DEFAULT true,
    "reviewStatus" "MediaReviewStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historical_boundaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "historical_boundaries_entityId_idx" ON "historical_boundaries"("entityId");

-- CreateIndex
CREATE INDEX "historical_boundaries_reviewStatus_idx" ON "historical_boundaries"("reviewStatus");

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "entities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_startDateId_fkey" FOREIGN KEY ("startDateId") REFERENCES "historical_dates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_endDateId_fkey" FOREIGN KEY ("endDateId") REFERENCES "historical_dates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_licenseId_fkey" FOREIGN KEY ("licenseId") REFERENCES "media_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historical_boundaries" ADD CONSTRAINT "historical_boundaries_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written integrity rules: every border names its source and attribution, and an approved one
-- records who approved it.
ALTER TABLE "historical_boundaries"
  ADD CONSTRAINT "historical_boundaries_named_source"
    CHECK (length(trim("sourceName")) > 0 AND length(trim("attribution")) > 0),
  ADD CONSTRAINT "historical_boundaries_is_area" CHECK ("geometry"->>'type' = 'MultiPolygon'),
  ADD CONSTRAINT "historical_boundaries_review_recorded"
    CHECK ("reviewStatus" = 'PENDING' OR "reviewedAt" IS NOT NULL);
