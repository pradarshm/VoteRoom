import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { APP_CONFIG, isDemoPollSlug, RATE_LIMITS } from "@/lib/config";
import {
  deriveDeviceEligibilityKey,
  readDeviceCredentialFromHeaders,
  verifyDeviceCredential,
} from "@/lib/device-credential";
import { assessDeviceBurstRisk } from "@/lib/device-risk";
import { getShowDemoPolls } from "@/lib/settings";
import { floorToBucketUtc, floorToHourUtc, recordPollMetric } from "@/lib/auth";
import {
  computeSubmissionPayloadHash,
  generateDisplayKey,
  getSessionHmacSecret,
  hashInvitationCode,
  hashReceiptToken,
  hashSessionKey,
  hmacSha256Hex,
  timingSafeHexEquals,
} from "@/lib/crypto";
import { deriveEligibilityKey, deriveRateLimitKey, resolveClientIp } from "@/lib/ip";
import { logger } from "@/lib/logger";
import { checkRateLimit, publishPollUpdate } from "@/lib/redis";
import { getEffectivePollStatus } from "@/lib/tally";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { voteSubmissionSchema } from "@/lib/validation";

export type VoteErrorCode =
  | "INVALID_INPUT"
  | "OPINION_TOO_LONG"
  | "POLL_NOT_FOUND"
  | "POLL_NOT_STARTED"
  | "POLL_PAUSED"
  | "POLL_CLOSED"
  | "POLL_ARCHIVED"
  | "INVALID_CANDIDATE"
  | "IP_UNAVAILABLE"
  | "DUPLICATE_IP"
  | "DUPLICATE_DEVICE"
  | "DEVICE_CREDENTIAL_REQUIRED"
  | "INVALID_DEVICE_CREDENTIAL"
  | "INVITATION_REQUIRED"
  | "INVALID_INVITATION"
  | "EXPIRED_INVITATION"
  | "REVOKED_INVITATION"
  | "DUPLICATE_INVITATION"
  | "CONFLICT_REPLAY"
  | "VERIFICATION_REQUIRED"
  | "VERIFICATION_FAILED"
  | "VERIFICATION_EXPIRED"
  | "VERIFICATION_OUTAGE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export type VoteResult =
  | {
      ok: true;
      replay: boolean;
      pollId: string;
      receiptToken: string;
      accepted: true;
    }
  | {
      ok: false;
      status: number;
      code: VoteErrorCode;
      retryAfterSeconds?: number;
    };

/**
 * Deterministic poll/session/idempotency-scoped receipt token so a verified retry
 * after a dropped response restores the exact same receipt cookie without storing
 * raw tokens or linking receipts to ballots.
 */
function deriveReceiptToken(
  pollId: string,
  sessionKeyHash: string,
  idempotencyKey: string
): string {
  return hmacSha256Hex(
    getSessionHmacSecret(),
    `receipt-token:${pollId.length}:${pollId}:${sessionKeyHash}:${idempotencyKey}`
  );
}

/**
 * Executes the single safe atomic vote submission pipeline.
 * Steps strictly match Section 7 of the VoteRoom specification:
 *  1. Strict schema validation + IP/session rate limits
 *  2. Idempotency replay resolution BEFORE consuming single-use verification tokens
 *  3. External Turnstile verification OUTSIDE the DB transaction
 *  4. Short PostgreSQL transaction with poll row lock (`FOR UPDATE`), DB wall-clock check,
 *     candidate membership check, atomic eligibility/invitation claim, ballot insert,
 *     independent opinion insert, and minimal receipt record
 *  5. Commit before acknowledging success or broadcasting Redis SSE invalidation
 */
export async function submitVote(params: {
  pollSlug: string;
  rawBody: unknown;
  headers: Headers;
  voterSessionId: string;
  skipRateLimitForDirectUnitTest?: boolean;
}): Promise<VoteResult> {
  // 1. Validate request payload strictly (rejects any injected extra fields).
  const rawObj =
    params.rawBody && typeof params.rawBody === "object"
      ? (params.rawBody as Record<string, unknown>)
      : null;

  if (
    rawObj &&
    typeof rawObj.opinion === "string" &&
    rawObj.opinion.length > APP_CONFIG.maxOpinionLength
  ) {
    return { ok: false, status: 400, code: "OPINION_TOO_LONG" };
  }

  const parsed = voteSubmissionSchema.safeParse(params.rawBody);
  if (!parsed.success) {
    return { ok: false, status: 400, code: "INVALID_INPUT" };
  }
  const input = parsed.data;
  const trimmedOpinion = input.opinion.trim();

  // 2. Resolve verified client IP from trusted server boundary.
  const resolvedIp = resolveClientIp(params.headers);
  const ipRateKey = deriveRateLimitKey(resolvedIp.ip);
  const sessionKeyHash = hashSessionKey(params.voterSessionId);

  // Look up poll metadata early (non-locked read for replay & mode checks).
  const pollMeta = await prisma.poll.findUnique({
    where: { slug: params.pollSlug },
    select: {
      id: true,
      votingMode: true,
      opinionMode: true,
      eligibilitySecretVersion: true,
      status: true,
      startsAt: true,
      endsAt: true,
    },
  });

  if (!pollMeta || pollMeta.status === "DRAFT") {
    return { ok: false, status: 404, code: "POLL_NOT_FOUND" };
  }
  if (isDemoPollSlug(params.pollSlug)) {
    const showDemoPolls = await getShowDemoPolls();
    if (!showDemoPolls) {
      return { ok: false, status: 404, code: "POLL_NOT_FOUND" };
    }
  }

  // Distributed Redis rate limiting tuned per voting mode (generous for shared Wi-Fi in Device mode).
  if (!params.skipRateLimitForDirectUnitTest) {
    const ipLimitConfig =
      pollMeta.votingMode === "DEVICE_BROWSER"
        ? RATE_LIMITS.deviceVoteAttemptByIp
        : RATE_LIMITS.voteAttempt;
    const perSessionLimitConfig =
      pollMeta.votingMode === "DEVICE_BROWSER"
        ? RATE_LIMITS.deviceVotePerCredential
        : RATE_LIMITS.votePerSession;

    const [ipLimit, sessionLimit] = await Promise.all([
      checkRateLimit({
        bucket: `vote-ip:${pollMeta.id}`,
        key: ipRateKey,
        limit: ipLimitConfig.limit,
        windowSeconds: ipLimitConfig.windowSeconds,
        failOpen: process.env.NODE_ENV !== "production",
      }),
      checkRateLimit({
        bucket: `vote-sess:${pollMeta.id}`,
        key: sessionKeyHash.slice(0, 32),
        limit: perSessionLimitConfig.limit,
        windowSeconds: perSessionLimitConfig.windowSeconds,
        failOpen: process.env.NODE_ENV !== "production",
      }),
    ]);

    if (!ipLimit.allowed || !sessionLimit.allowed) {
      const retryAfter = Math.max(
        ipLimit.retryAfterSeconds,
        sessionLimit.retryAfterSeconds,
        5
      );
      await recordPollMetric(pollMeta.id, "RATE_LIMITED");
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        retryAfterSeconds: retryAfter,
      };
    }
  }

  const invitationDigest =
    pollMeta.votingMode === "INVITATION" && input.invitationCode.trim()
      ? hashInvitationCode(pollMeta.id, input.invitationCode)
      : null;

  const payloadHash = computeSubmissionPayloadHash({
    pollId: pollMeta.id,
    sessionKeyHash,
    idempotencyKey: input.idempotencyKey,
    candidateId: input.candidateId,
    opinion: trimmedOpinion,
    publicConsent: input.publicConsent,
    invitationDigest,
  });

  // 3. Check idempotency replay FIRST before demanding a fresh single-use verification token.
  const existingReceipt = await prisma.submissionReceipt.findUnique({
    where: {
      pollId_idempotencyKey: {
        pollId: pollMeta.id,
        idempotencyKey: input.idempotencyKey,
      },
    },
    select: {
      sessionKeyHash: true,
      payloadHash: true,
    },
  });

  if (existingReceipt) {
    if (
      timingSafeHexEquals(existingReceipt.sessionKeyHash, sessionKeyHash) &&
      timingSafeHexEquals(existingReceipt.payloadHash, payloadHash)
    ) {
      return {
        ok: true,
        replay: true,
        pollId: pollMeta.id,
        receiptToken: deriveReceiptToken(
          pollMeta.id,
          sessionKeyHash,
          input.idempotencyKey
        ),
        accepted: true,
      };
    }
    return { ok: false, status: 409, code: "CONFLICT_REPLAY" };
  }

  // Validate mode-specific credential requirements BEFORE external verification.
  // NEVER silently fall back from DEVICE_BROWSER to STRICT_IP!
  if (pollMeta.votingMode === "STRICT_IP" && !resolvedIp.ip) {
    logger.error("strict_ip_unavailable", {
      pollId: pollMeta.id,
      reason: resolvedIp.reason,
    });
    return { ok: false, status: 503, code: "IP_UNAVAILABLE" };
  }

  let verifiedDeviceCredentialId: string | null = null;
  if (pollMeta.votingMode === "DEVICE_BROWSER") {
    const rawDeviceCookie = readDeviceCredentialFromHeaders(
      params.headers,
      pollMeta.id
    );
    const credCheck = verifyDeviceCredential(pollMeta.id, rawDeviceCookie);
    if (!credCheck.valid) {
      await recordPollMetric(pollMeta.id, "MISSING_DEVICE_CREDENTIAL");
      return {
        ok: false,
        status: 400,
        code:
          credCheck.reason === "MISSING"
            ? "DEVICE_CREDENTIAL_REQUIRED"
            : "INVALID_DEVICE_CREDENTIAL",
      };
    }
    verifiedDeviceCredentialId = credCheck.credentialId;

    // Coarse temporary shared-network burst monitor (flags for admin ONLY — never blocks genuine shared Wi-Fi).
    if (!params.skipRateLimitForDirectUnitTest) {
      const risk = await assessDeviceBurstRisk({
        pollId: pollMeta.id,
        hashedIpKey: ipRateKey,
      });
      if (risk.flaggedOnceInWindow) {
        await recordPollMetric(pollMeta.id, "SUSPICIOUS_BURST");
      }
    }
  }

  if (pollMeta.votingMode === "INVITATION" && !invitationDigest) {
    return { ok: false, status: 400, code: "INVITATION_REQUIRED" };
  }

  // Check invitation rate limit separately when invitation mode is active.
  if (
    pollMeta.votingMode === "INVITATION" &&
    !params.skipRateLimitForDirectUnitTest
  ) {
    const invLimit = await checkRateLimit({
      bucket: `invite:${pollMeta.id}`,
      key: ipRateKey,
      limit: RATE_LIMITS.invitationCheck.limit,
      windowSeconds: RATE_LIMITS.invitationCheck.windowSeconds,
      failOpen: process.env.NODE_ENV !== "production",
    });
    if (!invLimit.allowed) {
      await recordPollMetric(pollMeta.id, "RATE_LIMITED");
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        retryAfterSeconds: invLimit.retryAfterSeconds,
      };
    }
  }

  // 4. External bot verification OUTSIDE the database transaction.
  const turnstileResult = await verifyTurnstileToken({
    token: input.turnstileToken,
    expectedAction: "vote",
    remoteIp: resolvedIp.ip,
  });

  if (!turnstileResult.ok) {
    if (turnstileResult.code === "UNAVAILABLE") {
      await recordPollMetric(pollMeta.id, "VERIFICATION_OUTAGE");
      return { ok: false, status: 503, code: "VERIFICATION_OUTAGE" };
    }
    await recordPollMetric(pollMeta.id, "VERIFICATION_FAILED");
    const codeMap = {
      REQUIRED: "VERIFICATION_REQUIRED",
      INVALID: "VERIFICATION_FAILED",
      EXPIRED: "VERIFICATION_EXPIRED",
    } as const;
    return { ok: false, status: 400, code: codeMap[turnstileResult.code] };
  }

  const eligibilityKey =
    pollMeta.votingMode === "STRICT_IP" && resolvedIp.ip
      ? deriveEligibilityKey({
          pollId: pollMeta.id,
          canonicalIp: resolvedIp.ip,
          secretVersion: pollMeta.eligibilitySecretVersion,
        })
      : pollMeta.votingMode === "DEVICE_BROWSER" && verifiedDeviceCredentialId
        ? deriveDeviceEligibilityKey({
            pollId: pollMeta.id,
            credentialId: verifiedDeviceCredentialId,
            secretVersion: pollMeta.eligibilitySecretVersion,
          })
        : null;

  const receiptToken = deriveReceiptToken(
    pollMeta.id,
    sessionKeyHash,
    input.idempotencyKey
  );
  const receiptTokenHash = hashReceiptToken(receiptToken);

  // 5. Short, serialized PostgreSQL transaction.
  try {
    const txOutcome = await prisma.$transaction(
      async (tx) => {
        // Lock the poll row so concurrent votes and lifecycle transitions (pause/close) serialize cleanly.
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            status: string;
            votingMode: string;
            opinionMode: string;
            startsAt: Date;
            endsAt: Date;
            eligibilitySecretVersion: number;
            db_now: Date;
          }>
        >`
          SELECT
            "id", "status", "votingMode", "opinionMode",
            "startsAt", "endsAt", "eligibilitySecretVersion",
            NOW() AS db_now
          FROM "Poll"
          WHERE "id" = ${pollMeta.id}
          FOR UPDATE
        `;

        const lockedPoll = lockedRows[0];
        if (!lockedPoll || lockedPoll.status === "DRAFT") {
          return { kind: "error" as const, status: 404, code: "POLL_NOT_FOUND" as const };
        }

        const dbNow = new Date(lockedPoll.db_now);

        // Re-check idempotency replay inside the lock in case two identical retries raced.
        const lockedReplay = await tx.submissionReceipt.findUnique({
          where: {
            pollId_idempotencyKey: {
              pollId: lockedPoll.id,
              idempotencyKey: input.idempotencyKey,
            },
          },
          select: { sessionKeyHash: true, payloadHash: true },
        });

        if (lockedReplay) {
          if (
            timingSafeHexEquals(lockedReplay.sessionKeyHash, sessionKeyHash) &&
            timingSafeHexEquals(lockedReplay.payloadHash, payloadHash)
          ) {
            return { kind: "replay" as const, pollId: lockedPoll.id };
          }
          return { kind: "error" as const, status: 409, code: "CONFLICT_REPLAY" as const };
        }

        // Enforce effective status and DB wall-clock deadline strictly after lock acquisition.
        const effectiveStatus = getEffectivePollStatus(
          {
            status: lockedPoll.status as
              | "DRAFT"
              | "SCHEDULED"
              | "LIVE"
              | "PAUSED"
              | "CLOSED"
              | "ARCHIVED",
            startsAt: new Date(lockedPoll.startsAt),
            endsAt: new Date(lockedPoll.endsAt),
          },
          dbNow
        );

        if (effectiveStatus === "SCHEDULED") {
          return { kind: "error" as const, status: 409, code: "POLL_NOT_STARTED" as const };
        }
        if (effectiveStatus === "PAUSED") {
          return { kind: "error" as const, status: 409, code: "POLL_PAUSED" as const };
        }
        if (effectiveStatus === "CLOSED") {
          return {
            kind: "error" as const,
            status: 409,
            code: "POLL_CLOSED" as const,
            metric: "CLOSED_POLL_ATTEMPT" as const,
          };
        }
        if (effectiveStatus === "ARCHIVED") {
          return { kind: "error" as const, status: 409, code: "POLL_ARCHIVED" as const };
        }

        // Verify candidate belongs to THIS poll (also enforced by composite FK on Ballot).
        const candidate = await tx.candidate.findUnique({
          where: {
            pollId_id: {
              pollId: lockedPoll.id,
              id: input.candidateId,
            },
          },
          select: { id: true },
        });

        if (!candidate) {
          return { kind: "error" as const, status: 400, code: "INVALID_CANDIDATE" as const };
        }

        // Claim eligibility atomically based strictly on the stored poll's locked votingMode.
        if (lockedPoll.votingMode === "STRICT_IP") {
          if (!eligibilityKey) {
            return { kind: "error" as const, status: 503, code: "IP_UNAVAILABLE" as const };
          }
          // Final database uniqueness constraint on (pollId, eligibilityKey).
          await tx.eligibilityClaim.create({
            data: {
              pollId: lockedPoll.id,
              eligibilityKey,
              secretVersion: lockedPoll.eligibilitySecretVersion,
              claimedAt: dbNow,
            },
          });
        } else if (lockedPoll.votingMode === "DEVICE_BROWSER") {
          if (!eligibilityKey) {
            return {
              kind: "error" as const,
              status: 400,
              code: "DEVICE_CREDENTIAL_REQUIRED" as const,
            };
          }
          // Final database uniqueness constraint on (pollId, deviceEligibilityKey).
          // Independent of IP address, browser version, and session ID!
          await tx.eligibilityClaim.create({
            data: {
              pollId: lockedPoll.id,
              eligibilityKey,
              secretVersion: lockedPoll.eligibilitySecretVersion,
              claimedAt: dbNow,
            },
          });
        } else if (lockedPoll.votingMode === "INVITATION") {
          if (!invitationDigest) {
            return {
              kind: "error" as const,
              status: 400,
              code: "INVITATION_REQUIRED" as const,
            };
          }

          const inviteRows = await tx.$queryRaw<
            Array<{
              id: string;
              expiresAt: Date;
              revokedAt: Date | null;
              redeemedAt: Date | null;
            }>
          >`
            SELECT "id", "expiresAt", "revokedAt", "redeemedAt"
            FROM "InvitationCode"
            WHERE "pollId" = ${lockedPoll.id}
              AND "codeDigest" = ${invitationDigest}
            FOR UPDATE
          `;

          const invite = inviteRows[0];
          if (!invite) {
            return {
              kind: "error" as const,
              status: 400,
              code: "INVALID_INVITATION" as const,
              metric: "INVALID_INVITATION" as const,
            };
          }
          if (invite.revokedAt) {
            return {
              kind: "error" as const,
              status: 403,
              code: "REVOKED_INVITATION" as const,
              metric: "INVALID_INVITATION" as const,
            };
          }
          if (invite.redeemedAt) {
            return {
              kind: "error" as const,
              status: 409,
              code: "DUPLICATE_INVITATION" as const,
              metric: "DUPLICATE_INVITATION" as const,
            };
          }
          if (new Date(invite.expiresAt).getTime() <= dbNow.getTime()) {
            return {
              kind: "error" as const,
              status: 410,
              code: "EXPIRED_INVITATION" as const,
              metric: "INVALID_INVITATION" as const,
            };
          }

          await tx.invitationCode.update({
            where: { id: invite.id },
            data: { redeemedAt: dbNow },
          });
        }

        // Insert EXACTLY ONE anonymous Ballot (no IP, no eligibility key, no invitation, no opinion!).
        await tx.ballot.create({
          data: {
            displayKey: generateDisplayKey(),
            pollId: lockedPoll.id,
            candidateId: candidate.id,
            acceptedAt: dbNow,
            coarseBucket: floorToBucketUtc(dbNow, 5),
            hourBucket: floorToHourUtc(dbNow),
          },
        });

        // Save optional opinion completely independently (no candidateId, no ballotId!).
        if (trimmedOpinion.length > 0 && lockedPoll.opinionMode !== "DISABLED") {
          const safeConsent =
            lockedPoll.opinionMode === "MODERATED_PUBLIC" ? input.publicConsent : false;
          await tx.opinion.create({
            data: {
              pollId: lockedPoll.id,
              body: trimmedOpinion,
              publicConsent: safeConsent,
              moderationState: "PENDING",
              timeBucket: floorToHourUtc(dbNow),
            },
          });
        }

        // Record minimal idempotency & receipt proof (no candidateId stored!).
        await tx.submissionReceipt.create({
          data: {
            pollId: lockedPoll.id,
            sessionKeyHash,
            idempotencyKey: input.idempotencyKey,
            payloadHash,
            receiptTokenHash,
            status: "ACCEPTED",
            createdAt: dbNow,
          },
        });

        return { kind: "accepted" as const, pollId: lockedPoll.id };
      },
      { maxWait: 5000, timeout: 10000 }
    );

    if (txOutcome.kind === "error") {
      if ("metric" in txOutcome && txOutcome.metric) {
        await recordPollMetric(pollMeta.id, txOutcome.metric);
      }
      return {
        ok: false,
        status: txOutcome.status,
        code: txOutcome.code,
      };
    }

    // Broadcast safe invalidation signal ONLY after PostgreSQL transaction commits.
    if (txOutcome.kind === "accepted") {
      await publishPollUpdate(txOutcome.pollId);
    }

    return {
      ok: true,
      replay: txOutcome.kind === "replay",
      pollId: txOutcome.pollId,
      receiptToken,
      accepted: true,
    };
  } catch (err) {
    // Handle DB unique constraint violation on (pollId, eligibilityKey) -> DUPLICATE_IP.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const target = Array.isArray(err.meta?.target)
        ? err.meta.target.join(",")
        : String(err.meta?.target || "");

      if (target.includes("idempotencyKey")) {
        // Re-read in case an identical concurrent request won the race.
        const raced = await prisma.submissionReceipt.findUnique({
          where: {
            pollId_idempotencyKey: {
              pollId: pollMeta.id,
              idempotencyKey: input.idempotencyKey,
            },
          },
          select: { sessionKeyHash: true, payloadHash: true },
        });
        if (
          raced &&
          timingSafeHexEquals(raced.sessionKeyHash, sessionKeyHash) &&
          timingSafeHexEquals(raced.payloadHash, payloadHash)
        ) {
          return {
            ok: true,
            replay: true,
            pollId: pollMeta.id,
            receiptToken,
            accepted: true,
          };
        }
        return { ok: false, status: 409, code: "CONFLICT_REPLAY" };
      }

      if (target.includes("eligibilityKey")) {
        if (pollMeta.votingMode === "DEVICE_BROWSER") {
          await recordPollMetric(pollMeta.id, "DUPLICATE_DEVICE");
          return { ok: false, status: 409, code: "DUPLICATE_DEVICE" };
        }
        await recordPollMetric(pollMeta.id, "DUPLICATE_IP");
        return { ok: false, status: 409, code: "DUPLICATE_IP" };
      }

      if (pollMeta.votingMode === "DEVICE_BROWSER") {
        await recordPollMetric(pollMeta.id, "DUPLICATE_DEVICE");
        return { ok: false, status: 409, code: "DUPLICATE_DEVICE" };
      }
      await recordPollMetric(pollMeta.id, "DUPLICATE_IP");
      return { ok: false, status: 409, code: "DUPLICATE_IP" };
    }

    logger.error("vote_transaction_failed", {
      pollId: pollMeta.id,
      message: err instanceof Error ? err.message : "Unknown DB error",
    });
    return { ok: false, status: 500, code: "INTERNAL_ERROR" };
  }
}
