import crypto from "node:crypto";
import ipaddr from "ipaddr.js";
import { getEligibilitySecret } from "@/lib/env";

const INTERNAL_SOCKET_IP_HEADER = "x-voteroom-socket-ip";
const TRUSTED_GATEWAY_IP_HEADER = "x-voteroom-verified-ip";
const INTERNAL_VERIFIED_GATEWAY_HEADER = "x-voteroom-gateway-authenticated";
const LOCAL_TEST_IP_HEADER = "x-voteroom-test-ip";
const LOCAL_TEST_SECRET_HEADER = "x-voteroom-test-secret";

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Canonicalizes IPv4, IPv6, and IPv4-mapped IPv6 addresses to a deterministic string.
 * Equivalent representations (e.g. `2001:0db8::1` vs `2001:db8:0:0:0:0:0:1`,
 * or `::ffff:192.0.2.1` vs `192.0.2.1`) always resolve to the same canonical value.
 */
export function canonicalizeIp(rawIp: string): string | null {
  const trimmed = rawIp.trim();
  if (!trimmed) return null;

  // Strip optional IPv6 zone ID (e.g. %eth0) and brackets
  const cleaned = trimmed.split("%")[0].replace(/^\[|\]$/g, "");
  if (!ipaddr.isValid(cleaned)) return null;

  try {
    let parsed = ipaddr.parse(cleaned);
    if (parsed.kind() === "ipv6") {
      const v6 = parsed as ipaddr.IPv6;
      if (v6.isIPv4MappedAddress()) {
        parsed = v6.toIPv4Address();
      } else {
        // Compress & lowercase deterministically
        return v6.toNormalizedString().toLowerCase();
      }
    }
    return (parsed as ipaddr.IPv4).toString();
  } catch {
    return null;
  }
}

export interface ResolvedClientIp {
  ip: string | null;
  source: "test_adapter" | "gateway" | "socket" | "unavailable";
  reason?: string;
}

/**
 * Extracts the verified client IP address strictly from trusted server boundaries.
 * Never trusts arbitrary client X-Forwarded-For headers or browser-supplied IP fields.
 */
export function resolveClientIp(headers: Headers): ResolvedClientIp {
  const isProd = process.env.NODE_ENV === "production";
  const trustedProxyMode = (process.env.TRUSTED_PROXY_MODE || "none").toLowerCase();

  // Local-only automated test IP boundary adapter (hard-disabled in production).
  if (
    !isProd &&
    process.env.ENABLE_LOCAL_TEST_IP_ADAPTER === "true" &&
    process.env.LOCAL_TEST_IP_ADAPTER_SECRET &&
    process.env.LOCAL_TEST_IP_ADAPTER_SECRET.length >= 16
  ) {
    const testSecret = headers.get(LOCAL_TEST_SECRET_HEADER) || "";
    const testIp = headers.get(LOCAL_TEST_IP_HEADER) || "";
    if (
      testIp &&
      timingSafeEquals(testSecret, process.env.LOCAL_TEST_IP_ADAPTER_SECRET)
    ) {
      const canonical = canonicalizeIp(testIp);
      if (canonical) {
        return { ip: canonical, source: "test_adapter" };
      }
    }
  }

  // Vercel managed edge proxy (enabled ONLY when running on Vercel runtime).
  if (trustedProxyMode === "vercel") {
    if (process.env.VERCEL === "1") {
      const vercelForwarded = headers.get("x-vercel-forwarded-for") || "";
      const candidate =
        vercelForwarded.split(",")[0]?.trim() ||
        (headers.get("x-real-ip") || "").trim();
      if (candidate) {
        const canonical = canonicalizeIp(candidate);
        if (canonical) {
          return { ip: canonical, source: "gateway" };
        }
      }
    }
    return {
      ip: null,
      source: "unavailable",
      reason: "VERCEL_CLIENT_IP_UNAVAILABLE",
    };
  }

  // Gateway / Cloudflare authenticated reverse-proxy header (verified in server.mjs).
  if (trustedProxyMode === "gateway" || trustedProxyMode === "cloudflare") {
    const authenticated = headers.get(INTERNAL_VERIFIED_GATEWAY_HEADER) === "true";
    const gatewayIp = headers.get(TRUSTED_GATEWAY_IP_HEADER) || "";
    if (authenticated && gatewayIp) {
      const canonical = canonicalizeIp(gatewayIp);
      if (canonical) {
        return { ip: canonical, source: "gateway" };
      }
    }
    // Fail closed if proxy mode is configured but header could not be verified.
    return {
      ip: null,
      source: "unavailable",
      reason: "TRUSTED_PROXY_IP_MISSING",
    };
  }

  // Direct TCP socket peer IP recorded by server.mjs.
  const socketIp = headers.get(INTERNAL_SOCKET_IP_HEADER) || "";
  if (socketIp) {
    const canonical = canonicalizeIp(socketIp);
    if (canonical) {
      return { ip: canonical, source: "socket" };
    }
  }

  // Never fall back to X-Forwarded-For or a shared constant like "unknown".
  return {
    ip: null,
    source: "unavailable",
    reason: isProd
      ? "CLIENT_IP_UNAVAILABLE"
      : "SOCKET_IP_MISSING_CHECK_SERVER_MJS",
  };
}

/**
 * Derives a poll-specific pseudonymous HMAC-SHA-256 eligibility key.
 * Uses unambiguous length-prefixed encoding of purpose, secret version, poll ID, and canonical IP.
 */
export function deriveEligibilityKey(params: {
  pollId: string;
  canonicalIp: string;
  secretVersion: number;
}): string {
  const { pollId, canonicalIp, secretVersion } = params;
  const normalizedIp = canonicalizeIp(canonicalIp);
  if (!normalizedIp) {
    throw new Error("Cannot derive eligibility key from invalid IP address.");
  }
  const secret = getEligibilitySecret(secretVersion);
  const purpose = "voteroom:ip-eligibility";
  const versionStr = `v${secretVersion}`;
  const payload = [
    purpose.length,
    purpose,
    versionStr.length,
    versionStr,
    pollId.length,
    pollId,
    normalizedIp.length,
    normalizedIp,
  ].join(":");

  return crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

/**
 * Derives a rate-limit bucket key without storing raw IP addresses in Redis keys.
 */
export function deriveRateLimitKey(rawIp: string | null): string {
  const secret =
    process.env.SESSION_HMAC_SECRET || "voteroom-local-dev-ratelimit-fallback";
  const value = rawIp ? canonicalizeIp(rawIp) || "unparsed" : "no-ip";
  return crypto
    .createHmac("sha256", secret)
    .update(`rl:${value}`, "utf8")
    .digest("hex")
    .slice(0, 32);
}
