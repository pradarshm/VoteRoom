import crypto from "node:crypto";
import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";
import * as OTPAuth from "otpauth";
import { APP_CONFIG } from "@/lib/config";

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, {
    memoryCost: 19456, // OWASP Argon2id minimum recommended
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });
}

export async function verifyPassword(
  passwordHash: string,
  password: string
): Promise<boolean> {
  try {
    return await argon2Verify(passwordHash, password);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function hmacSha256Hex(secret: string, input: string): string {
  return crypto.createHmac("sha256", secret).update(input, "utf8").digest("hex");
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export function getSessionHmacSecret(): string {
  const secret = process.env.SESSION_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_HMAC_SECRET must be configured (>= 32 chars).");
  }
  return secret;
}

function getMfaEncryptionKey(): Buffer {
  const keyHex = process.env.MFA_ENCRYPTION_KEY;
  if (!keyHex || keyHex.length < 32) {
    throw new Error("MFA_ENCRYPTION_KEY must be configured (>= 32 chars).");
  }
  return crypto.createHash("sha256").update(keyHex, "utf8").digest();
}

export function encryptMfaSecret(base32Secret: string): string {
  const key = getMfaEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(base32Secret, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptMfaSecret(payload: string): string {
  const [ivB64, tagB64, encB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !encB64) {
    throw new Error("Malformed encrypted MFA secret.");
  }
  const key = getMfaEncryptionKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function generateTotpEnrollment(email: string): {
  base32Secret: string;
  otpauthUri: string;
} {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: APP_CONFIG.productName,
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  });
  return {
    base32Secret: secret.base32,
    otpauthUri: totp.toString(),
  };
}

export function verifyTotpToken(base32Secret: string, token: string): boolean {
  const cleaned = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  const totp = new OTPAuth.TOTP({
    issuer: APP_CONFIG.productName,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  const delta = totp.validate({ token: cleaned, window: 1 });
  return delta !== null;
}

export function generateRecoveryCodes(count = APP_CONFIG.recoveryCodeCount): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashInvitationCode(pollId: string, rawCode: string): string {
  const normalized = normalizeCode(rawCode);
  return hmacSha256Hex(
    getSessionHmacSecret(),
    `invite:${pollId.length}:${pollId}:${normalized}`
  );
}

export function generateInvitationCode(): string {
  // 128-bit entropy encoded in URL-safe uppercase base32-like groups (no ambiguous O/0/I/1).
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(16);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}`;
}

export function hashReceiptToken(rawReceipt: string): string {
  return hmacSha256Hex(getSessionHmacSecret(), `receipt:${rawReceipt}`);
}

export function hashSessionKey(rawSessionId: string): string {
  return hmacSha256Hex(getSessionHmacSecret(), `voter-session:${rawSessionId}`);
}

/**
 * Computes a keyed payload digest for idempotency checks without storing
 * candidateId in SubmissionReceipt. Same payload => matching digest.
 * Conflicting payload => mismatch => 409 without revealing prior selection.
 */
export function computeSubmissionPayloadHash(params: {
  pollId: string;
  sessionKeyHash: string;
  idempotencyKey: string;
  candidateId: string;
  opinion: string;
  publicConsent: boolean;
  invitationDigest?: string | null;
}): string {
  const canonical = JSON.stringify([
    params.pollId,
    params.sessionKeyHash,
    params.idempotencyKey,
    params.candidateId,
    params.opinion.trim(),
    params.publicConsent ? 1 : 0,
    params.invitationDigest || "",
  ]);
  return hmacSha256Hex(getSessionHmacSecret(), `submission:${canonical}`);
}

export function generateDisplayKey(): string {
  return crypto.randomBytes(16).toString("base64url");
}
