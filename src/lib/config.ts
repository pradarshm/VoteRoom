export const APP_CONFIG = {
  productName: process.env.APP_NAME || "VoteRoom",
  defaultTimezone: process.env.DEFAULT_TIMEZONE || "Asia/Kolkata",
  minCandidates: 2,
  maxCandidates: 30,
  maxOpinionLength: 500,
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB
  maxImageDimension: 4096,
  maxImagePixels: 16_000_000, // 16 MP
  allowedImageMimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  latestActivityCount: 20,
  delayedActivityWindowMinutes: 10,
  sessionCookieName: "vr_admin_session",
  voterSessionCookieName: "vr_voter_session",
  langCookieName: "vr_lang",
  themeCookieName: "vr_theme",
  receiptCookiePrefix: "vr_receipt_",
  deviceCookiePrefix: "vr_dev_",
  adminSessionTtlHours: 12,
  adminMfaPendingTtlMinutes: 10,
  voterSessionTtlDays: 30,
  recoveryCodeCount: 8,
  contactEmail: process.env.CONTACT_EMAIL || "",
  privacyPolicyUrl: process.env.PRIVACY_POLICY_URL || "",
} as const;

export const RATE_LIMITS = {
  adminLogin: { limit: 8, windowSeconds: 300 }, // 8 per 5m per IP
  adminMfa: { limit: 10, windowSeconds: 300 },
  voteAttempt: { limit: 30, windowSeconds: 60 }, // tolerant for shared Wi-Fi networks
  deviceVoteAttemptByIp: { limit: 60, windowSeconds: 60 }, // generous for hostel/office Wi-Fi in Device mode
  deviceVotePerCredential: { limit: 12, windowSeconds: 60 },
  deviceBurstRisk: { threshold: 10, windowSeconds: 300 }, // coarse signal only (flags, never blocks shared Wi-Fi)
  votePerSession: { limit: 12, windowSeconds: 60 },
  invitationCheck: { limit: 20, windowSeconds: 300 },
  imageUpload: { limit: 30, windowSeconds: 300 },
  publicRead: { limit: 180, windowSeconds: 60 },
} as const;

export const DEMO_POLL_SLUGS = [
  "campus-fest-headliner-2026",
  "annual-design-theme-draft",
  "neighborhood-movie-night-2026",
  "team-outing-invite-demo",
] as const;

export function isDemoPollSlug(slug: string): boolean {
  return (DEMO_POLL_SLUGS as readonly string[]).includes(slug);
}

export function getReceiptCookieName(pollId: string): string {
  const safeId = pollId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
  return `${APP_CONFIG.receiptCookiePrefix}${safeId}`;
}

export function getDeviceCredentialCookieName(pollId: string): string {
  const safeId = pollId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
  return `${APP_CONFIG.deviceCookiePrefix}${safeId}`;
}

export function getVotingModeDisplayLabel(
  mode: "STRICT_IP" | "DEVICE_BROWSER" | "INVITATION"
): string {
  switch (mode) {
    case "STRICT_IP":
      return "Strict IP (One vote per observed public IP)";
    case "DEVICE_BROWSER":
      return "Device / Browser (Best effort — one vote per persistent browser credential)";
    case "INVITATION":
      return "Verified (Single-use invitation code)";
  }
}
