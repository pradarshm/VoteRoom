import { cookies } from "next/headers";
import type { AdminRole, MetricEventType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { APP_CONFIG } from "@/lib/config";
import { generateOpaqueToken, sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";

export interface AuthenticatedAdmin {
  sessionId: string;
  adminId: string;
  email: string;
  name: string;
  role: AdminRole;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  needsMfaEnrollment: boolean;
  needsMfaChallenge: boolean;
}

export function isMfaRequired(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  return process.env.REQUIRE_ADMIN_MFA === "true";
}

export async function createAdminSession(params: {
  adminId: string;
  mfaVerified: boolean;
  userAgent?: string | null;
  ttlMinutes?: number;
}): Promise<{ rawToken: string; maxAgeSeconds: number }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const maxAgeSeconds = params.ttlMinutes
    ? params.ttlMinutes * 60
    : APP_CONFIG.adminSessionTtlHours * 3600;
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);
  const userAgentSummary = params.userAgent
    ? params.userAgent.slice(0, 120)
    : null;

  await prisma.adminSession.create({
    data: {
      adminId: params.adminId,
      tokenHash,
      mfaVerified: params.mfaVerified,
      expiresAt,
      userAgentSummary,
    },
  });

  return { rawToken, maxAgeSeconds };
}

/**
 * Reads the current admin session from cookies (never cached).
 * Returns null if missing, revoked, expired, or user disabled.
 */
export async function getCurrentAdminSession(): Promise<AuthenticatedAdmin | null> {
  const store = await cookies();
  const rawToken = store.get(APP_CONFIG.sessionCookieName)?.value;
  if (!rawToken || rawToken.length < 20) return null;

  const tokenHash = sha256Hex(rawToken);
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash },
    include: { admin: true },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    return null;
  }
  if (!session.admin.isActive) {
    return null;
  }

  const mfaRequired = isMfaRequired();
  const needsMfaChallenge = session.admin.mfaEnabled && !session.mfaVerified;
  const needsMfaEnrollment = mfaRequired && !session.admin.mfaEnabled;

  return {
    sessionId: session.id,
    adminId: session.admin.id,
    email: session.admin.email,
    name: session.admin.name,
    role: session.admin.role,
    mfaEnabled: session.admin.mfaEnabled,
    mfaVerified: session.mfaVerified,
    needsMfaEnrollment,
    needsMfaChallenge,
  };
}

/**
 * Enforces full admin authorization (valid session + completed MFA if enabled/required).
 */
export async function requireFullAdmin(
  allowedRoles?: AdminRole[]
): Promise<AuthenticatedAdmin | null> {
  const session = await getCurrentAdminSession();
  if (!session) return null;
  if (session.needsMfaChallenge || session.needsMfaEnrollment) return null;
  if (allowedRoles && !allowedRoles.includes(session.role)) return null;
  return session;
}

export async function revokeAdminSession(sessionId: string): Promise<void> {
  await prisma.adminSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function recordAuditLog(params: {
  adminId?: string | null;
  action: string;
  pollId?: string | null;
  reason?: string | null;
  changes?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    const safeChanges = params.changes
      ? (sanitizeAuditChanges(params.changes) as Prisma.InputJsonValue)
      : undefined;
    await prisma.adminAuditLog.create({
      data: {
        adminId: params.adminId || null,
        action: params.action,
        pollId: params.pollId || null,
        reason: params.reason ? params.reason.slice(0, 500) : null,
        changesJson: safeChanges,
      },
    });
  } catch (err) {
    logger.error("audit_log_write_failed", {
      action: params.action,
      message: err instanceof Error ? err.message : "DB error",
    });
  }
}

const AUDIT_BLOCKED_KEYS = /(password|secret|token|hash|code|ip|eligibility|opinion|body)/i;

function sanitizeAuditChanges(
  input: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (AUDIT_BLOCKED_KEYS.test(key)) {
      out[key] = "[REDACTED]";
    } else if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      !(value instanceof Date)
    ) {
      out[key] = sanitizeAuditChanges(value as Record<string, unknown>);
    } else if (typeof value === "string" && value.length > 200) {
      out[key] = `${value.slice(0, 200)}…`;
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function floorToHourUtc(date: Date): Date {
  const d = new Date(date.getTime());
  d.setUTCMinutes(0, 0, 0);
  return d;
}

export function floorToBucketUtc(date: Date, minutes: number): Date {
  const ms = minutes * 60_000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

/**
 * Increments privacy-safe aggregate attempt counters (no voter identity or candidate).
 */
export async function recordPollMetric(
  pollId: string,
  eventType: MetricEventType
): Promise<void> {
  try {
    const hourBucket = floorToHourUtc(new Date());
    await prisma.pollMetricEvent.upsert({
      where: {
        pollId_eventType_hourBucket: { pollId, eventType, hourBucket },
      },
      create: {
        pollId,
        eventType,
        hourBucket,
        count: 1,
      },
      update: {
        count: { increment: 1 },
      },
    });
  } catch (err) {
    logger.warn("metric_event_failed", {
      pollId,
      eventType,
      message: err instanceof Error ? err.message : "DB error",
    });
  }
}
