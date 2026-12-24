-- Additive table for persistent WebP media storage on serverless hosts (e.g. Vercel).
-- Stores only validated, EXIF-stripped, resized WebP bytes under immutable UUID keys.
CREATE TABLE IF NOT EXISTS "MediaAsset" (
  "key" TEXT NOT NULL,
  "contentType" TEXT NOT NULL DEFAULT 'image/webp',
  "bytes" BYTEA NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("key")
);
