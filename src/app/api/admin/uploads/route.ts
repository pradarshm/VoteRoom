import { APP_CONFIG, RATE_LIMITS } from "@/lib/config";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import { deriveRateLimitKey, resolveClientIp } from "@/lib/ip";
import { checkRateLimit } from "@/lib/redis";
import { jsonNoStore, verifyRequestOrigin } from "@/lib/http";
import { processAndStoreImage } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const resolvedIp = resolveClientIp(request.headers);
  const rl = await checkRateLimit({
    bucket: "admin-upload",
    key: `${admin.adminId}:${deriveRateLimitKey(resolvedIp.ip)}`,
    limit: RATE_LIMITS.imageUpload.limit,
    windowSeconds: RATE_LIMITS.imageUpload.windowSeconds,
    failOpen: process.env.NODE_ENV !== "production",
  });

  if (!rl.allowed) {
    return jsonNoStore(
      { error: "RATE_LIMITED", retryAfterSeconds: rl.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonNoStore({ error: "INVALID_MULTIPART" }, { status: 400 });
  }

  const file = formData.get("file");
  const kindRaw = formData.get("kind");
  const kind = kindRaw === "banner" ? "banner" : "candidate";

  if (!file || !(file instanceof File)) {
    return jsonNoStore({ error: "FILE_REQUIRED" }, { status: 400 });
  }

  if (file.size > APP_CONFIG.maxUploadBytes) {
    return jsonNoStore(
      { error: "FILE_TOO_LARGE", message: "Image exceeds the 5 MB limit." },
      { status: 413 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const result = await processAndStoreImage(buffer, kind);

  if (!result.ok) {
    return jsonNoStore(
      { error: result.code, message: result.message },
      { status: result.code === "STORAGE_FAILED" ? 500 : 400 }
    );
  }

  await recordAuditLog({
    adminId: admin.adminId,
    action: "IMAGE_UPLOADED",
    changes: {
      kind,
      mediaKey: result.key,
      width: result.width,
      height: result.height,
      byteSize: result.byteSize,
    },
  });

  return jsonNoStore(
    {
      ok: true,
      key: result.key,
      url: `/api/media/${result.key}`,
      width: result.width,
      height: result.height,
    },
    { status: 201 }
  );
}
