import { z } from "zod";

const nonEmptyHexOrSecret = z.string().min(32, "Secret must be at least 32 characters");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_NAME: z.string().min(1).default("VoteRoom"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DEFAULT_TIMEZONE: z.string().min(1).default("Asia/Kolkata"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379/0"),
  ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION: z.coerce.number().int().min(1).default(1),
  ELIGIBILITY_HMAC_SECRET_V1: nonEmptyHexOrSecret,
  DEVICE_CREDENTIAL_HMAC_SECRET: z.string().optional().default(""),
  SESSION_HMAC_SECRET: nonEmptyHexOrSecret,
  MFA_ENCRYPTION_KEY: nonEmptyHexOrSecret,
  TRUSTED_PROXY_MODE: z.enum(["none", "gateway", "cloudflare", "vercel"]).default("none"),
  TRUSTED_PROXY_SECRET: z.string().optional().default(""),
  TRUSTED_PROXY_CIDRS: z.string().optional().default("127.0.0.1/32,::1/128"),
  TURNSTILE_MODE: z.enum(["disabled", "test", "live"]).default("disabled"),
  TURNSTILE_SITE_KEY: z.string().optional().default(""),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),
  TURNSTILE_EXPECTED_HOSTNAME: z.string().optional().default("localhost"),
  REQUIRE_ADMIN_MFA: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  ENABLE_LOCAL_TEST_IP_ADAPTER: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  LOCAL_TEST_IP_ADAPTER_SECRET: z.string().optional().default(""),
  UPLOAD_STORAGE_MODE: z.enum(["local", "database", "s3"]).default("local"),
  UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
  ELIGIBILITY_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function validateEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const env = parsed.data;

  // Production-hardening assertions (never allow test bypasses or weak modes in production).
  if (env.NODE_ENV === "production") {
    if (env.ENABLE_LOCAL_TEST_IP_ADAPTER) {
      throw new Error(
        "SECURITY ERROR: ENABLE_LOCAL_TEST_IP_ADAPTER must be false in production."
      );
    }
    if (env.TURNSTILE_MODE !== "live") {
      throw new Error(
        "SECURITY ERROR: TURNSTILE_MODE must be 'live' in production. Test or disabled modes are rejected."
      );
    }
    if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY) {
      throw new Error(
        "SECURITY ERROR: TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are required in production."
      );
    }
    if (
      env.TURNSTILE_SITE_KEY.startsWith("1x00000000") ||
      env.TURNSTILE_SECRET_KEY.startsWith("1x00000000")
    ) {
      throw new Error(
        "SECURITY ERROR: Cloudflare Turnstile test keys are rejected in production."
      );
    }
    if (!env.REQUIRE_ADMIN_MFA) {
      throw new Error(
        "SECURITY ERROR: REQUIRE_ADMIN_MFA must be true in production."
      );
    }
    if (
      (env.TRUSTED_PROXY_MODE === "gateway" ||
        env.TRUSTED_PROXY_MODE === "cloudflare") &&
      env.TRUSTED_PROXY_SECRET.length < 16
    ) {
      throw new Error(
        "SECURITY ERROR: TRUSTED_PROXY_SECRET (>=16 chars) is required when TRUSTED_PROXY_MODE is 'gateway' or 'cloudflare' in production."
      );
    }
    if (env.TRUSTED_PROXY_MODE === "vercel" && process.env.VERCEL !== "1") {
      throw new Error(
        "SECURITY ERROR: TRUSTED_PROXY_MODE='vercel' is only allowed on Vercel runtime (VERCEL=1)."
      );
    }
    if (env.APP_URL.startsWith("http://") && !env.APP_URL.includes("localhost") && !env.APP_URL.includes("127.0.0.1")) {
      throw new Error("SECURITY ERROR: APP_URL must use https:// in production.");
    }
  }

  return env;
}

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    // Allow build-time static analysis without crashing when runtime secrets are injected later.
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return envSchema.parse({
        NODE_ENV: process.env.NODE_ENV || "production",
        DATABASE_URL:
          process.env.DATABASE_URL ||
          "postgresql://build:build@127.0.0.1:5432/build",
        ELIGIBILITY_HMAC_SECRET_V1:
          process.env.ELIGIBILITY_HMAC_SECRET_V1 ||
          "0".repeat(64),
        SESSION_HMAC_SECRET:
          process.env.SESSION_HMAC_SECRET || "0".repeat(64),
        MFA_ENCRYPTION_KEY:
          process.env.MFA_ENCRYPTION_KEY || "0".repeat(64),
      });
    }
    cachedEnv = validateEnv(process.env);
  }
  return cachedEnv;
}

export function getEligibilitySecret(version: number): string {
  const key = `ELIGIBILITY_HMAC_SECRET_V${version}`;
  const value = process.env[key];
  if (!value || value.length < 32) {
    throw new Error(
      `Missing or invalid eligibility HMAC secret for version ${version} (${key}).`
    );
  }
  return value;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
