import { z } from "zod";
import { APP_CONFIG } from "@/lib/config";

export const slugSchema = z
  .string()
  .trim()
  .min(3, "Slug must be at least 3 characters")
  .max(80, "Slug must be at most 80 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers, and single hyphens only"
  );

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

const optionalUrlOrKey = z
  .string()
  .trim()
  .max(120)
  .optional()
  .nullable()
  .refine(
    (v) => !v || /^[a-f0-9-]{36}\.webp$/i.test(v),
    "Invalid media key format"
  );

export const pollCreateSchema = z
  .object({
    title: z.string().trim().min(3, "Title is required").max(160),
    titleHi: z.string().trim().max(160).optional().nullable(),
    slug: slugSchema,
    description: z.string().trim().max(800).optional().nullable(),
    descriptionHi: z.string().trim().max(800).optional().nullable(),
    rules: z.string().trim().max(2500).optional().nullable(),
    rulesHi: z.string().trim().max(2500).optional().nullable(),
    bannerKey: optionalUrlOrKey,
    votingMode: z.enum(["STRICT_IP", "DEVICE_BROWSER", "INVITATION"]).default("STRICT_IP"),
    resultVisibility: z
      .enum(["LIVE", "AFTER_VOTING", "AFTER_CLOSE"])
      .default("LIVE"),
    activityMode: z
      .enum(["LIVE_20", "DELAYED_GROUPED", "OFF"])
      .default("LIVE_20"),
    opinionMode: z
      .enum(["DISABLED", "ADMIN_ONLY", "MODERATED_PUBLIC"])
      .default("ADMIN_ONLY"),
    shuffleCandidates: z.boolean().default(false),
    isFeatured: z.boolean().default(false),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    timezone: z.string().trim().min(1).max(64).default("Asia/Kolkata"),
    contactEmail: z
      .string()
      .trim()
      .email("Invalid contact email")
      .optional()
      .nullable()
      .or(z.literal("")),
    privacyNotice: z.string().trim().max(1500).optional().nullable(),
    privacyNoticeHi: z.string().trim().max(1500).optional().nullable(),
  })
  .refine(
    (data) => new Date(data.endsAt).getTime() > new Date(data.startsAt).getTime(),
    {
      message: "Closing time must be after opening time.",
      path: ["endsAt"],
    }
  );

export const pollUpdateDraftSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    titleHi: z.string().trim().max(160).optional().nullable(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(800).optional().nullable(),
    descriptionHi: z.string().trim().max(800).optional().nullable(),
    rules: z.string().trim().max(2500).optional().nullable(),
    rulesHi: z.string().trim().max(2500).optional().nullable(),
    bannerKey: optionalUrlOrKey,
    votingMode: z.enum(["STRICT_IP", "DEVICE_BROWSER", "INVITATION"]).optional(),
    resultVisibility: z.enum(["LIVE", "AFTER_VOTING", "AFTER_CLOSE"]).optional(),
    activityMode: z.enum(["LIVE_20", "DELAYED_GROUPED", "OFF"]).optional(),
    opinionMode: z.enum(["DISABLED", "ADMIN_ONLY", "MODERATED_PUBLIC"]).optional(),
    shuffleCandidates: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    startsAt: z.string().datetime({ offset: true }).optional(),
    endsAt: z.string().datetime({ offset: true }).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    contactEmail: z
      .string()
      .trim()
      .email()
      .optional()
      .nullable()
      .or(z.literal("")),
    privacyNotice: z.string().trim().max(1500).optional().nullable(),
    privacyNoticeHi: z.string().trim().max(1500).optional().nullable(),
  });

export const candidateInputSchema = z.object({
  name: z.string().trim().min(1, "Candidate name is required").max(100),
  nameHi: z.string().trim().max(100).optional().nullable(),
  bio: z.string().trim().max(280).optional().nullable(),
  bioHi: z.string().trim().max(280).optional().nullable(),
  photoKey: optionalUrlOrKey,
  photoFocalX: z.number().min(0).max(100).default(50),
  photoFocalY: z.number().min(0).max(100).default(50),
  sortOrder: z.number().int().min(0).max(100).optional(),
});

export const candidateReorderSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(APP_CONFIG.maxCandidates),
});

export const pollLifecycleSchema = z.object({
  action: z.enum(["schedule", "start", "pause", "resume", "close", "archive", "duplicate", "feature", "unfeature"]),
  reason: z.string().trim().max(300).optional(),
  confirmIrreversibleClose: z.boolean().optional(),
});

export const voteSubmissionSchema = z
  .object({
    candidateId: z.string().uuid("Invalid candidate ID"),
    idempotencyKey: z
      .string()
      .trim()
      .min(16, "Invalid submission key")
      .max(128)
      .regex(/^[a-zA-Z0-9_-]+$/),
    opinion: z
      .string()
      .max(APP_CONFIG.maxOpinionLength, "Opinion must be 500 characters or fewer")
      .optional()
      .default(""),
    publicConsent: z.boolean().optional().default(false),
    invitationCode: z.string().trim().max(64).optional().default(""),
    turnstileToken: z.string().max(4096).optional().default(""),
  })
  .strict();

export const invitationBatchSchema = z.object({
  count: z.number().int().min(1).max(500),
  expiresAt: z.string().datetime({ offset: true }),
  labelPrefix: z.string().trim().max(40).optional().default("Voter"),
});

export const opinionModerationSchema = z.object({
  action: z.enum(["approve", "hide", "remove"]),
  reason: z.string().trim().max(250).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(200),
});

export const mfaVerifySchema = z.object({
  code: z.string().trim().min(6).max(20),
});

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
