import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { APP_CONFIG } from "@/lib/config";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

const SAFE_MEDIA_KEY_REGEX = /^[a-f0-9-]{36}\.webp$/i;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);
let mediaTableEnsured = false;

function shouldUseDbStorage(): boolean {
  return (
    process.env.UPLOAD_STORAGE_MODE === "database" ||
    process.env.VERCEL === "1"
  );
}

async function ensureMediaAssetTable(): Promise<void> {
  if (mediaTableEnsured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "MediaAsset" (
      "key" TEXT NOT NULL,
      "contentType" TEXT NOT NULL DEFAULT 'image/webp',
      "bytes" BYTEA NOT NULL,
      "byteSize" INTEGER NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("key")
    )
  `);
  mediaTableEnsured = true;
}

export function getUploadDir(): string {
  const dir = process.env.UPLOAD_DIR || "./data/uploads";
  return path.resolve(process.cwd(), dir);
}

export function isValidMediaKey(key: string): boolean {
  return SAFE_MEDIA_KEY_REGEX.test(key);
}

export function getMediaFilePath(key: string): string | null {
  if (!isValidMediaKey(key)) return null;
  const uploadDir = getUploadDir();
  const fullPath = path.resolve(uploadDir, key);
  if (!fullPath.startsWith(uploadDir + path.sep)) {
    return null;
  }
  return fullPath;
}

export type ImageValidationError =
  | "FILE_TOO_LARGE"
  | "EMPTY_FILE"
  | "INVALID_FORMAT"
  | "DIMENSIONS_TOO_LARGE"
  | "DECODE_FAILED"
  | "STORAGE_FAILED";

export type ProcessedImageResult =
  | { ok: true; key: string; width: number; height: number; byteSize: number }
  | { ok: false; code: ImageValidationError; message: string };

/**
 * Validates actual decoded image bytes using sharp (rejecting SVG, HTML, executables,
 * spoofed extensions), caps pixel dimensions, strips EXIF/metadata, re-encodes to WebP,
 * and saves under a fresh UUID key (PostgreSQL MediaAsset on Vercel, local disk in dev/Docker).
 */
export async function processAndStoreImage(
  buffer: Buffer,
  kind: "candidate" | "banner"
): Promise<ProcessedImageResult> {
  if (!buffer || buffer.byteLength === 0) {
    return { ok: false, code: "EMPTY_FILE", message: "Image file is empty." };
  }
  if (buffer.byteLength > APP_CONFIG.maxUploadBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: "Image exceeds the 5 MB limit.",
    };
  }

  // Reject SVG/XML/HTML headers immediately before passing to decoder.
  const head = buffer.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
  if (
    head.startsWith("<svg") ||
    head.startsWith("<?xml") ||
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script")
  ) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      message: "SVG, HTML, and XML files are not accepted. Upload JPEG, PNG, or WebP.",
    };
  }

  let output: { data: Buffer; info: sharp.OutputInfo };
  try {
    const metadata = await sharp(buffer, { limitInputPixels: APP_CONFIG.maxImagePixels })
      .metadata();

    if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format)) {
      return {
        ok: false,
        code: "INVALID_FORMAT",
        message: "Only valid JPEG, PNG, and WebP images are supported.",
      };
    }

    const width = metadata.width || 0;
    const height = metadata.height || 0;
    if (
      width < 1 ||
      height < 1 ||
      width > APP_CONFIG.maxImageDimension ||
      height > APP_CONFIG.maxImageDimension ||
      width * height > APP_CONFIG.maxImagePixels
    ) {
      return {
        ok: false,
        code: "DIMENSIONS_TOO_LARGE",
        message: `Image dimensions must be within ${APP_CONFIG.maxImageDimension}×${APP_CONFIG.maxImageDimension} pixels.`,
      };
    }

    const maxSize =
      kind === "banner" ? { width: 1600, height: 640 } : { width: 960, height: 960 };

    // Re-encode with metadata stripped (.rotate() applies EXIF orientation then drops EXIF).
    output = await sharp(buffer, { limitInputPixels: APP_CONFIG.maxImagePixels })
      .rotate()
      .resize(maxSize.width, maxSize.height, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 84, effort: 4 })
      .toBuffer({ resolveWithObject: true });
  } catch (err) {
    logger.warn("image_decode_failed", {
      message: err instanceof Error ? err.message : "Decode error",
    });
    return {
      ok: false,
      code: "DECODE_FAILED",
      message: "File could not be decoded as a safe JPEG, PNG, or WebP image.",
    };
  }

  const key = `${crypto.randomUUID()}.webp`;
  try {
    if (shouldUseDbStorage()) {
      await ensureMediaAssetTable();
      await prisma.mediaAsset.create({
        data: {
          key,
          contentType: "image/webp",
          bytes: new Uint8Array(output.data),
          byteSize: output.info.size,
        },
      });
    } else {
      const uploadDir = getUploadDir();
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(uploadDir, key), output.data);
    }

    return {
      ok: true,
      key,
      width: output.info.width,
      height: output.info.height,
      byteSize: output.info.size,
    };
  } catch (err) {
    logger.error("image_storage_failed", {
      mode: shouldUseDbStorage() ? "database" : "local",
      message: err instanceof Error ? err.message : "Storage write error",
    });
    return {
      ok: false,
      code: "STORAGE_FAILED",
      message: "Image could not be saved right now. Please try again.",
    };
  }
}

export async function readMediaBytes(key: string): Promise<Buffer | null> {
  if (!isValidMediaKey(key)) return null;

  if (shouldUseDbStorage()) {
    try {
      await ensureMediaAssetTable();
      const row = await prisma.mediaAsset.findUnique({
        where: { key },
        select: { bytes: true },
      });
      if (row) return Buffer.from(row.bytes);
    } catch (err) {
      logger.error("image_read_failed", {
        mode: "database",
        message: err instanceof Error ? err.message : "DB read error",
      });
    }
  }

  const fullPath = getMediaFilePath(key);
  if (!fullPath) return null;
  try {
    return await fs.readFile(fullPath);
  } catch {
    return null;
  }
}
