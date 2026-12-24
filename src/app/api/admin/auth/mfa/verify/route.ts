import { prisma } from "@/lib/db";
import { APP_CONFIG, RATE_LIMITS } from "@/lib/config";
import {
  getCurrentAdminSession,
  recordAuditLog,
} from "@/lib/auth";
import {
  decryptMfaSecret,
  generateRecoveryCodes,
  normalizeCode,
  sha256Hex,
  verifyTotpToken,
} from "@/lib/crypto";
import { deriveRateLimitKey, resolveClientIp } from "@/lib/ip";
import { checkRateLimit } from "@/lib/redis";
import {
  jsonNoStore,
  readBoundedJson,
  setAdminSessionCookie,
  verifyRequestOrigin,
} from "@/lib/http";
import { mfaVerifySchema } from "@/lib/validation";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const session = await getCurrentAdminSession();
  if (!session) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const resolvedIp = resolveClientIp(request.headers);
  const rl = await checkRateLimit({
    bucket: "admin-mfa",
    key: `${session.adminId}:${deriveRateLimitKey(resolvedIp.ip)}`,
    limit: RATE_LIMITS.adminMfa.limit,
    windowSeconds: RATE_LIMITS.adminMfa.windowSeconds,
    failOpen: process.env.NODE_ENV !== "production",
  });

  if (!rl.allowed) {
    return jsonNoStore(
      { error: "RATE_LIMITED", retryAfterSeconds: rl.retryAfterSeconds },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  const body = await readBoundedJson(request, 4 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = mfaVerifySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_MFA_CODE" }, { status: 400 });
  }

  const admin = await prisma.adminUser.findUnique({
    where: { id: session.adminId },
  });
  if (!admin || !admin.mfaSecretEncrypted) {
    return jsonNoStore({ error: "MFA_NOT_ENROLLED" }, { status: 400 });
  }

  const rawInput = parsed.data.code.trim();
  let verified = false;
  let usedRecoveryCode = false;

  // Try TOTP 6-digit token first.
  const secret = decryptMfaSecret(admin.mfaSecretEncrypted);
  if (/^\d{6}$/.test(rawInput.replace(/\s+/g, ""))) {
    verified = verifyTotpToken(secret, rawInput);
  }

  // Fallback to single-use recovery code if MFA is already enabled.
  if (!verified && admin.mfaEnabled) {
    const normalized = normalizeCode(rawInput);
    const codeHash = sha256Hex(`recovery:${admin.id}:${normalized}`);
    const match = await prisma.adminRecoveryCode.findFirst({
      where: {
        adminId: admin.id,
        codeHash,
        usedAt: null,
      },
    });
    if (match) {
      await prisma.adminRecoveryCode.update({
        where: { id: match.id },
        data: { usedAt: new Date() },
      });
      verified = true;
      usedRecoveryCode = true;
    }
  }

  if (!verified) {
    await recordAuditLog({
      adminId: admin.id,
      action: "ADMIN_MFA_FAILED",
    });
    return jsonNoStore({ error: "INVALID_MFA_CODE" }, { status: 401 });
  }

  let newRecoveryCodes: string[] | null = null;
  if (!admin.mfaEnabled) {
    newRecoveryCodes = generateRecoveryCodes();
    await prisma.$transaction([
      prisma.adminUser.update({
        where: { id: admin.id },
        data: { mfaEnabled: true, lastLoginAt: new Date() },
      }),
      prisma.adminRecoveryCode.deleteMany({
        where: { adminId: admin.id },
      }),
      prisma.adminRecoveryCode.createMany({
        data: newRecoveryCodes.map((code) => ({
          adminId: admin.id,
          codeHash: sha256Hex(`recovery:${admin.id}:${normalizeCode(code)}`),
        })),
      }),
    ]);
    await recordAuditLog({
      adminId: admin.id,
      action: "ADMIN_MFA_ENABLED",
    });
  } else {
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });
    await recordAuditLog({
      adminId: admin.id,
      action: usedRecoveryCode
        ? "ADMIN_MFA_RECOVERY_USED"
        : "ADMIN_MFA_VERIFIED",
    });
  }

  // Upgrade the existing session to mfaVerified = true and extend TTL.
  const fullTtlSeconds = APP_CONFIG.adminSessionTtlHours * 3600;
  await prisma.adminSession.update({
    where: { id: session.sessionId },
    data: {
      mfaVerified: true,
      expiresAt: new Date(Date.now() + fullTtlSeconds * 1000),
    },
  });

  const store = await cookies();
  const rawToken = store.get(APP_CONFIG.sessionCookieName)?.value;
  const response = jsonNoStore({
    ok: true,
    mfaEnabled: true,
    usedRecoveryCode,
    recoveryCodes: newRecoveryCodes, // shown ONLY once upon initial enrollment
  });

  if (rawToken) {
    setAdminSessionCookie(response, rawToken, fullTtlSeconds);
  }
  return response;
}
