import { logger } from "@/lib/logger";

export interface TurnstileConfig {
  mode: "disabled" | "test" | "live";
  siteKey: string | null;
  enabled: boolean;
}

const CLOUDFLARE_TEST_SITE_KEY = "1x00000000000000000000AA";
const CLOUDFLARE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";

export function getPublicTurnstileConfig(): TurnstileConfig {
  const isProd = process.env.NODE_ENV === "production";
  const mode = (process.env.TURNSTILE_MODE || "disabled") as
    | "disabled"
    | "test"
    | "live";

  if (isProd) {
    return {
      mode: "live",
      siteKey: process.env.TURNSTILE_SITE_KEY || null,
      enabled: true,
    };
  }

  if (mode === "test") {
    return {
      mode: "test",
      siteKey: process.env.TURNSTILE_SITE_KEY || CLOUDFLARE_TEST_SITE_KEY,
      enabled: true,
    };
  }

  if (mode === "live") {
    return {
      mode: "live",
      siteKey: process.env.TURNSTILE_SITE_KEY || null,
      enabled: true,
    };
  }

  return { mode: "disabled", siteKey: null, enabled: false };
}

export type TurnstileResult =
  | { ok: true }
  | { ok: false; code: "REQUIRED" | "INVALID" | "EXPIRED" | "UNAVAILABLE" };

export async function verifyTurnstileToken(params: {
  token: string | undefined | null;
  expectedAction: string;
  remoteIp?: string | null;
}): Promise<TurnstileResult> {
  const isProd = process.env.NODE_ENV === "production";
  const mode = process.env.TURNSTILE_MODE || "disabled";

  if (isProd && mode !== "live") {
    logger.error("turnstile_invalid_prod_config", { mode });
    return { ok: false, code: "UNAVAILABLE" };
  }

  if (!isProd && mode === "disabled") {
    // Development-only convenience when explicitly configured disabled.
    return { ok: true };
  }

  // Test adapter token check for local automated tests (strictly non-prod).
  if (!isProd && mode === "test") {
    if (!params.token) return { ok: false, code: "REQUIRED" };
    if (params.token === "test-outage-token") return { ok: false, code: "UNAVAILABLE" };
    if (params.token === "test-expired-token") return { ok: false, code: "EXPIRED" };
    if (params.token === "test-invalid-token") return { ok: false, code: "INVALID" };
    if (params.token.startsWith("XXXX.") || params.token === "test-valid-token") {
      return { ok: true };
    }
    // Otherwise attempt real Cloudflare test secret verification
    const secret = process.env.TURNSTILE_SECRET_KEY || CLOUDFLARE_TEST_SECRET_KEY;
    return callSiteverify({
      secret,
      token: params.token,
      expectedAction: params.expectedAction,
      expectedHostname: undefined,
      remoteIp: params.remoteIp,
    });
  }

  // Live production verification
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || (isProd && secret.startsWith("1x00000000"))) {
    logger.error("turnstile_missing_secret");
    return { ok: false, code: "UNAVAILABLE" };
  }

  if (!params.token || params.token.trim().length < 10) {
    return { ok: false, code: "REQUIRED" };
  }

  return callSiteverify({
    secret,
    token: params.token.trim(),
    expectedAction: params.expectedAction,
    expectedHostname: process.env.TURNSTILE_EXPECTED_HOSTNAME || undefined,
    remoteIp: params.remoteIp,
  });
}

async function callSiteverify(params: {
  secret: string;
  token: string;
  expectedAction: string;
  expectedHostname?: string;
  remoteIp?: string | null;
}): Promise<TurnstileResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const form = new URLSearchParams();
    form.set("secret", params.secret);
    form.set("response", params.token);
    if (params.remoteIp) {
      form.set("remoteip", params.remoteIp);
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: controller.signal,
        cache: "no-store",
      }
    );

    if (!res.ok) {
      logger.warn("turnstile_http_error", { status: res.status });
      return { ok: false, code: "UNAVAILABLE" };
    }

    const data = (await res.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
      "error-codes"?: string[];
    };

    if (!data.success) {
      const codes = data["error-codes"] || [];
      if (codes.includes("timeout-or-duplicate")) {
        return { ok: false, code: "EXPIRED" };
      }
      if (codes.includes("internal-error")) {
        return { ok: false, code: "UNAVAILABLE" };
      }
      return { ok: false, code: "INVALID" };
    }

    if (params.expectedAction && data.action && data.action !== params.expectedAction) {
      return { ok: false, code: "INVALID" };
    }

    if (
      params.expectedHostname &&
      data.hostname &&
      data.hostname !== params.expectedHostname
    ) {
      return { ok: false, code: "INVALID" };
    }

    return { ok: true };
  } catch (err) {
    logger.warn("turnstile_fetch_failed", {
      message: err instanceof Error ? err.message : "Network error",
    });
    return { ok: false, code: "UNAVAILABLE" };
  } finally {
    clearTimeout(timeout);
  }
}
