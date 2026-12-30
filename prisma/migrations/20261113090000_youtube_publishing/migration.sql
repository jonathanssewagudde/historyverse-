
-- AlterTable
ALTER TABLE "youtube_videos" ADD COLUMN     "captionsUploaded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "processingStatus" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "quotaUnits" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "thumbnailId" TEXT,
ADD COLUMN     "thumbnailSet" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "uploadSessionEnc" TEXT;

-- AddForeignKey
ALTER TABLE "youtube_videos" ADD CONSTRAINT "youtube_videos_thumbnailId_fkey" FOREIGN KEY ("thumbnailId") REFERENCES "thumbnails"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written integrity rules.
-- A render is uploaded at most once at a time: a second upload is only allowed after a failure.
CREATE UNIQUE INDEX "youtube_videos_one_upload_per_render" ON "youtube_videos"("renderId")
  WHERE "uploadStatus" <> 'FAILED';

ALTER TABLE "youtube_videos"
  ADD CONSTRAINT "youtube_videos_quota_nonnegative" CHECK ("quotaUnits" >= 0),
  -- YouTube's own id is recorded before anything else is sent for the video.
  ADD CONSTRAINT "youtube_videos_extras_need_video_id"
    CHECK (("thumbnailSet" = false AND "captionsUploaded" = false AND "verifiedAt" IS NULL) OR "videoId" IS NOT NULL);
