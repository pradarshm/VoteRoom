import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getDeviceCredentialCookieName } from "@/lib/config";
import { getEligibilitySecret } from "@/lib/env";
import { hmacSha256Hex } from "@/lib/crypto";
import { isSecureCookieEnv } from "@/lib/http";

const CREDENTIAL_VERSION = "v1";
const MIN_COOKIE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days minimum
const MAX_COOKIE_TTL_SECONDS = 400 * 24 * 60 * 60; // browser cookie ceiling (~400 days)
const POST_CLOSE_GRACE_SECONDS = 7 * 24 * 60 * 60; // 7 days after poll close

function getDeviceSigningSecret(): string {
  const dedicated = process.env.DEVICE_CREDENTIAL_HMAC_SECRET;
  if (dedicated && dedicated.length >= 32) {
    return dedicated;
  }
  const fallback = process.env.SESSION_HMAC_SECRET;
  if (!fallback || fallback.length < 32) {
    throw new Error(
      "DEVICE_CREDENTIAL_HMAC_SECRET (or SESSION_HMAC_SECRET >= 32 chars) must be configured."
    );
  }
  return fallback;
}

function signCredential(pollId: string, credentialId: string): string {
  const secret = getDeviceSigningSecret();
  const payload = [
    "voteroom:device-cookie",
    CREDENTIAL_VERSION,
    pollId.length,
    pollId,
    credentialId.length,
    credentialId,
  ].join(":");
  return crypto
    .createHmac("sha256", secret)
    .update(payload, "utf8")
    .digest("base64url");
}

function timingSafeBase64UrlEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface IssuedDeviceCredential {
  credentialId: string;
  cookieValue: string;
}

/**
 * Generates a high-entropy (192-bit), server-signed opaque browser credential
 * strictly bound to a single poll room.
 */
export function issueDeviceCredential(pollId: string): IssuedDeviceCredential {
  const credentialId = crypto.randomBytes(24).toString("base64url");
  const signature = signCredential(pollId, credentialId);
  return {
    credentialId,
    cookieValue: `${CREDENTIAL_VERSION}.${credentialId}.${signature}`,
  };
}

export type DeviceCredentialCheck =
  | { valid: true; credentialId: string }
  | { valid: false; reason: "MISSING" | "INVALID" };

/**
 * Verifies the format, HMAC signature, and poll binding of a persistent browser credential.
 * Rejects tampered cookies and credentials copied from a different room.
 */
export function verifyDeviceCredential(
  pollId: string,
  rawCookieValue: string | null | undefined
): DeviceCredentialCheck {
  if (!rawCookieValue || !rawCookieValue.trim()) {
    return { valid: false, reason: "MISSING" };
  }
  const parts = rawCookieValue.trim().split(".");
  if (parts.length !== 3) {
    return { valid: false, reason: "INVALID" };
  }
  const [version, credentialId, signature] = parts;
  if (
    version !== CREDENTIAL_VERSION ||
    !/^[A-Za-z0-9_-]{24,64}$/.test(credentialId) ||
    !/^[A-Za-z0-9_-]{32,64}$/.test(signature)
  ) {
    return { valid: false, reason: "INVALID" };
  }

  const expected = signCredential(pollId, credentialId);
  if (!timingSafeBase64UrlEquals(signature, expected)) {
    return { valid: false, reason: "INVALID" };
  }
  return { valid: true, credentialId };
}

/**
 * Derives the poll-scoped database eligibility key for Device / Browser mode.
 * Independent of IP address, browser version, User-Agent, and voter session ID.
 * Uses a distinct purpose string so keys can never collide with Strict IP digests.
 */
export function deriveDeviceEligibilityKey(params: {
  pollId: string;
  credentialId: string;
  secretVersion: number;
}): string {
  const secret =
    process.env.DEVICE_CREDENTIAL_HMAC_SECRET &&
    process.env.DEVICE_CREDENTIAL_HMAC_SECRET.length >= 32
      ? process.env.DEVICE_CREDENTIAL_HMAC_SECRET
      : getEligibilitySecret(params.secretVersion);

  const purpose = "voteroom:device-eligibility";
  const versionStr = `v${params.secretVersion}`;
  const modeStr = "DEVICE_BROWSER";
  const payload = [
    purpose.length,
    purpose,
    versionStr.length,
    versionStr,
    modeStr.length,
    modeStr,
    params.pollId.length,
    params.pollId,
    params.credentialId.length,
    params.credentialId,
  ].join(":");

  return hmacSha256Hex(secret, payload);
}

/**
 * Computes cookie persistence covering the poll close deadline + grace period,
 * bounded safely within browser cookie lifetime limits.
 */
export function computeDeviceCookieMaxAgeSeconds(pollEndsAt: Date): number {
  const untilCloseSec = Math.ceil(
    (pollEndsAt.getTime() - Date.now()) / 1000 + POST_CLOSE_GRACE_SECONDS
  );
  return Math.min(
    MAX_COOKIE_TTL_SECONDS,
    Math.max(MIN_COOKIE_TTL_SECONDS, untilCloseSec)
  );
}

export function attachDeviceCredentialCookie(
  response: NextResponse,
  pollId: string,
  cookieValue: string,
  pollEndsAt: Date
): void {
  const maxAge = computeDeviceCookieMaxAgeSeconds(pollEndsAt);
  response.cookies.set(getDeviceCredentialCookieName(pollId), cookieValue, {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: "lax",
    path: "/",
    maxAge,
    expires: new Date(Date.now() + maxAge * 1000),
  });
}

export function parseCookieFromHeader(
  cookieHeader: string | null | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(pair.slice(eqIdx + 1).trim());
      } catch {
        return pair.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

export function readDeviceCredentialFromHeaders(
  headers: Headers,
  pollId: string
): string | null {
  const name = getDeviceCredentialCookieName(pollId);
  return parseCookieFromHeader(headers.get("cookie"), name);
}
