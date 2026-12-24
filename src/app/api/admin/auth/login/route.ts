import { prisma } from "@/lib/db";
import { APP_CONFIG, RATE_LIMITS } from "@/lib/config";
import { createAdminSession, isMfaRequired, recordAuditLog } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { deriveRateLimitKey, resolveClientIp } from "@/lib/ip";
import { checkRateLimit } from "@/lib/redis";
import {
  jsonNoStore,
  readBoundedJson,
  setAdminSessionCookie,
  verifyRequestOrigin,
} from "@/lib/http";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const resolvedIp = resolveClientIp(request.headers);
  const rl = await checkRateLimit({
    bucket: "admin-login",
    key: deriveRateLimitKey(resolvedIp.ip),
    limit: RATE_LIMITS.adminLogin.limit,
    windowSeconds: RATE_LIMITS.adminLogin.windowSeconds,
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

  const body = await readBoundedJson(request, 8 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = loginSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_CREDENTIALS" }, { status: 400 });
  }

  const email = parsed.data.email.toLowerCase();
  const admin = await prisma.adminUser.findUnique({ where: { email } });

  if (!admin || !admin.isActive) {
    await recordAuditLog({
      action: "ADMIN_LOGIN_FAILED",
      reason: "Unknown or inactive account",
    });
    return jsonNoStore({ error: "INVALID_CREDENTIALS" }, { status: 401 });
  }

  const passwordValid = await verifyPassword(admin.passwordHash, parsed.data.password);
  if (!passwordValid) {
    await recordAuditLog({
      adminId: admin.id,
      action: "ADMIN_LOGIN_FAILED",
      reason: "Invalid password",
    });
    return jsonNoStore({ error: "INVALID_CREDENTIALS" }, { status: 401 });
  }

  const mfaRequired = isMfaRequired();
  const needsMfaChallenge = admin.mfaEnabled;
  const needsMfaEnrollment = mfaRequired && !admin.mfaEnabled;

  const { rawToken, maxAgeSeconds } = await createAdminSession({
    adminId: admin.id,
    mfaVerified: !needsMfaChallenge && !needsMfaEnrollment,
    userAgent: request.headers.get("user-agent"),
    ttlMinutes:
      needsMfaChallenge || needsMfaEnrollment
        ? APP_CONFIG.adminMfaPendingTtlMinutes
        : undefined,
  });

  if (!needsMfaChallenge && !needsMfaEnrollment) {
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });
    await recordAuditLog({
      adminId: admin.id,
      action: "ADMIN_LOGIN_SUCCESS",
    });
  }

  const response = jsonNoStore({
    ok: true,
    admin: {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      mfaEnabled: admin.mfaEnabled,
    },
    needsMfaChallenge,
    needsMfaEnrollment,
  });

  setAdminSessionCookie(response, rawToken, maxAgeSeconds);
  return response;
}
