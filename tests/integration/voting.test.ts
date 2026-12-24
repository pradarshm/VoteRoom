import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Point integration tests strictly at isolated local test DB & Redis DB 1!
const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://voteroom:voteroom_dev_password@127.0.0.1:5432/voteroom_test?schema=public";
const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/1";
const TEST_ADAPTER_SECRET = "test-adapter-secret-value-at-least-32-chars";

Object.assign(process.env, { NODE_ENV: "test" });
process.env.DATABASE_URL = TEST_DB_URL;
process.env.REDIS_URL = TEST_REDIS_URL;
process.env.ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION = "1";
process.env.ELIGIBILITY_HMAC_SECRET_V1 = "1".repeat(64);
process.env.SESSION_HMAC_SECRET = "2".repeat(64);
process.env.MFA_ENCRYPTION_KEY = "3".repeat(64);
process.env.TRUSTED_PROXY_MODE = "none";
process.env.TURNSTILE_MODE = "test";
process.env.ENABLE_LOCAL_TEST_IP_ADAPTER = "true";
process.env.LOCAL_TEST_IP_ADAPTER_SECRET = TEST_ADAPTER_SECRET;

import { prisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { generateInvitationCode, hashInvitationCode } from "@/lib/crypto";
import { getPublicPollSnapshot } from "@/lib/polls";
import { submitVote } from "@/lib/vote";

function testHeaders(ip: string): Headers {
  return new Headers({
    "x-voteroom-test-ip": ip,
    "x-voteroom-test-secret": TEST_ADAPTER_SECRET,
  });
}

function randKey(): string {
  return crypto.randomBytes(16).toString("hex");
}

async function createTestPoll(overrides: Partial<{
  slug: string;
  status: "DRAFT" | "SCHEDULED" | "LIVE" | "PAUSED" | "CLOSED" | "ARCHIVED";
  votingMode: "STRICT_IP" | "INVITATION";
  resultVisibility: "LIVE" | "AFTER_VOTING" | "AFTER_CLOSE";
  activityMode: "LIVE_20" | "DELAYED_GROUPED" | "OFF";
  opinionMode: "DISABLED" | "ADMIN_ONLY" | "MODERATED_PUBLIC";
  startsAt: Date;
  endsAt: Date;
}> = {}) {
  const now = new Date();
  const slug = overrides.slug || `test-${crypto.randomBytes(5).toString("hex")}`;
  const targetStatus = overrides.status || "LIVE";
  const created = await prisma.poll.create({
    data: {
      slug,
      title: `Integration Test Poll ${slug}`,
      status: "DRAFT",
      votingMode: overrides.votingMode || "STRICT_IP",
      resultVisibility: overrides.resultVisibility || "LIVE",
      activityMode: overrides.activityMode || "LIVE_20",
      opinionMode: overrides.opinionMode || "MODERATED_PUBLIC",
      startsAt: overrides.startsAt || new Date(now.getTime() - 60_000),
      endsAt: overrides.endsAt || new Date(now.getTime() + 3600_000),
      eligibilitySecretVersion: 1,
      candidates: {
        create: [
          { name: "Alpha", sortOrder: 0 },
          { name: "Beta", sortOrder: 1 },
          { name: "Gamma", sortOrder: 2 },
        ],
      },
    },
    include: { candidates: { orderBy: { sortOrder: "asc" } } },
  });
  if (targetStatus !== "DRAFT") {
    await prisma.poll.update({
      where: { id: created.id },
      data: { status: targetStatus },
    });
  }
  return { ...created, status: targetStatus };
}

beforeAll(async () => {
  await prisma.$connect();
  const [{ db_name }] = await prisma.$queryRaw<Array<{ db_name: string }>>`
    SELECT current_database() AS db_name
  `;
  if (!db_name.endsWith("_test")) {
    throw new Error(`Refusing to run integration tests against non-test DB: ${db_name}`);
  }
  await getRedis().flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  getRedis().disconnect();
});

describe("T02, T03, T04, T05: Strict IP enforcement, concurrency & replay safety", () => {
  it("T02: blocks second vote from same IP even with fresh browser session/cookies", async () => {
    const poll = await createTestPoll();
    const first = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.10"),
      voterSessionId: "browser-session-1",
    });
    expect(first.ok).toBe(true);

    // Cleared cookies / new incognito context -> new voterSessionId, same trusted IP.
    const second = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[1].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.10"),
      voterSessionId: "browser-session-2",
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.status).toBe(409);
      expect(second.code).toBe("DUPLICATE_IP");
    }

    const ballotCount = await prisma.ballot.count({ where: { pollId: poll.id } });
    expect(ballotCount).toBe(1);
  });

  it("T03: 20 concurrent submissions from same IP produce EXACTLY 1 ballot, 1 claim, <=1 opinion", async () => {
    const poll = await createTestPoll();
    const ip = "203.0.113.20";

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        submitVote({
          pollSlug: poll.slug,
          rawBody: {
            candidateId: poll.candidates[i % 3].id,
            idempotencyKey: randKey(),
            opinion: `Concurrent note #${i}`,
            publicConsent: true,
            turnstileToken: "test-valid-token",
          },
          headers: testHeaders(ip),
          voterSessionId: `concurrent-sess-${i}`,
          skipRateLimitForDirectUnitTest: true,
        })
      )
    );

    const accepted = results.filter((r) => r.ok);
    const duplicates = results.filter((r) => !r.ok && r.code === "DUPLICATE_IP");

    expect(accepted).toHaveLength(1);
    expect(duplicates).toHaveLength(19);

    const [ballots, claims, opinions] = await Promise.all([
      prisma.ballot.count({ where: { pollId: poll.id } }),
      prisma.eligibilityClaim.count({ where: { pollId: poll.id } }),
      prisma.opinion.count({ where: { pollId: poll.id } }),
    ]);

    expect(ballots).toBe(1);
    expect(claims).toBe(1);
    expect(opinions).toBe(1);
  });

  it("T04: idempotent retry returns saved outcome safely; conflicting payload returns 409", async () => {
    const poll = await createTestPoll();
    const idem = randKey();
    const session = "replay-session-1";

    const first = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: idem,
        opinion: "Original note",
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.30"),
      voterSessionId: session,
    });
    expect(first.ok).toBe(true);

    // Retry matching request even with an expired/missing Turnstile token (simulates lost response).
    const replay = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: idem,
        opinion: "Original note",
        turnstileToken: "test-expired-token",
      },
      headers: testHeaders("203.0.113.30"),
      voterSessionId: session,
    });
    expect(replay.ok).toBe(true);
    if (replay.ok && first.ok) {
      expect(replay.replay).toBe(true);
      expect(replay.receiptToken).toBe(first.receiptToken);
    }

    // Conflicting reuse of same idempotencyKey with a different candidate must fail safely.
    const conflict = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[1].id,
        idempotencyKey: idem,
        opinion: "Original note",
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.30"),
      voterSessionId: session,
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.code).toBe("CONFLICT_REPLAY");

    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(1);
    expect(await prisma.opinion.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it("T05: equivalent IPv6 and IPv4-mapped IPv6 addresses collide properly", async () => {
    const poll1 = await createTestPoll();
    const v6a = await submitVote({
      pollSlug: poll1.slug,
      rawBody: {
        candidateId: poll1.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("2001:0db8:0000:0000::0042"),
      voterSessionId: "v6-a",
    });
    expect(v6a.ok).toBe(true);

    const v6b = await submitVote({
      pollSlug: poll1.slug,
      rawBody: {
        candidateId: poll1.candidates[1].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("2001:db8::42"),
      voterSessionId: "v6-b",
    });
    expect(v6b.ok).toBe(false);
    if (!v6b.ok) expect(v6b.code).toBe("DUPLICATE_IP");

    const mapped1 = await submitVote({
      pollSlug: poll1.slug,
      rawBody: {
        candidateId: poll1.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("::ffff:198.51.100.88"),
      voterSessionId: "m-1",
    });
    expect(mapped1.ok).toBe(true);

    const mapped2 = await submitVote({
      pollSlug: poll1.slug,
      rawBody: {
        candidateId: poll1.candidates[1].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("198.51.100.88"),
      voterSessionId: "m-2",
    });
    expect(mapped2.ok).toBe(false);
    if (!mapped2.ok) expect(mapped2.code).toBe("DUPLICATE_IP");
  });
});

describe("T06: Independent polls & cross-poll candidate protection", () => {
  it("allows one vote per poll from same IP and rejects cross-poll candidate", async () => {
    const pollA = await createTestPoll();
    const pollB = await createTestPoll();
    const ip = "203.0.113.60";

    const vA = await submitVote({
      pollSlug: pollA.slug,
      rawBody: {
        candidateId: pollA.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(ip),
      voterSessionId: "s-a",
    });
    expect(vA.ok).toBe(true);

    // Cross-poll candidate rejected with zero DB changes.
    const cross = await submitVote({
      pollSlug: pollB.slug,
      rawBody: {
        candidateId: pollA.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(ip),
      voterSessionId: "s-cross",
    });
    expect(cross.ok).toBe(false);
    if (!cross.ok) expect(cross.code).toBe("INVALID_CANDIDATE");
    expect(await prisma.ballot.count({ where: { pollId: pollB.id } })).toBe(0);

    // Valid vote in Poll B from the same IP succeeds!
    const vB = await submitVote({
      pollSlug: pollB.slug,
      rawBody: {
        candidateId: pollB.candidates[1].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(ip),
      voterSessionId: "s-b",
    });
    expect(vB.ok).toBe(true);
  });
});

describe("T07: Single-use invitation codes & rollback safety", () => {
  it("allows 2 valid codes from same shared IP, blocks expired/revoked/reused, preserves code on rollback", async () => {
    const poll = await createTestPoll({ votingMode: "INVITATION" });
    const now = new Date();
    const code1 = generateInvitationCode();
    const code2 = generateInvitationCode();
    const expiredCode = generateInvitationCode();
    const revokedCode = generateInvitationCode();

    await prisma.invitationCode.createMany({
      data: [
        {
          pollId: poll.id,
          codeDigest: hashInvitationCode(poll.id, code1),
          batchId: "b1",
          expiresAt: new Date(now.getTime() + 3600_000),
        },
        {
          pollId: poll.id,
          codeDigest: hashInvitationCode(poll.id, code2),
          batchId: "b1",
          expiresAt: new Date(now.getTime() + 3600_000),
        },
        {
          pollId: poll.id,
          codeDigest: hashInvitationCode(poll.id, expiredCode),
          batchId: "b1",
          expiresAt: new Date(now.getTime() - 60_000),
        },
        {
          pollId: poll.id,
          codeDigest: hashInvitationCode(poll.id, revokedCode),
          batchId: "b1",
          expiresAt: new Date(now.getTime() + 3600_000),
          revokedAt: now,
        },
      ],
    });

    const sharedIp = "198.51.100.77";

    // Expired & revoked fail
    const expRes = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: expiredCode,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(sharedIp),
      voterSessionId: "inv-exp",
    });
    expect(expRes.ok).toBe(false);
    if (!expRes.ok) expect(expRes.code).toBe("EXPIRED_INVITATION");

    const revRes = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: revokedCode,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(sharedIp),
      voterSessionId: "inv-rev",
    });
    expect(revRes.ok).toBe(false);
    if (!revRes.ok) expect(revRes.code).toBe("REVOKED_INVITATION");

    // Verification outage must NOT burn code1
    const outageRes = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: code1,
        turnstileToken: "test-outage-token",
      },
      headers: testHeaders(sharedIp),
      voterSessionId: "inv-outage",
    });
    expect(outageRes.ok).toBe(false);
    if (!outageRes.ok) expect(outageRes.code).toBe("VERIFICATION_OUTAGE");

    // Both valid codes succeed from the EXACT SAME shared Wi-Fi IP!
    const ok1 = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: code1,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(sharedIp),
      voterSessionId: "inv-1",
    });
    const ok2 = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[1].id,
        idempotencyKey: randKey(),
        invitationCode: code2,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders(sharedIp),
      voterSessionId: "inv-2",
    });
    expect(ok1.ok).toBe(true);
    expect(ok2.ok).toBe(true);

    // Reusing code1 from a completely different IP must fail!
    const reuse = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[2].id,
        idempotencyKey: randKey(),
        invitationCode: code1,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.200"),
      voterSessionId: "inv-reuse",
    });
    expect(reuse.ok).toBe(false);
    if (!reuse.ok) expect(reuse.code).toBe("DUPLICATE_INVITATION");

    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(2);
  });

  it("T07b: rollback on invalid candidate does NOT burn a valid invitation code", async () => {
    const otherPoll = await createTestPoll();
    const poll = await createTestPoll({ votingMode: "INVITATION" });
    const code = generateInvitationCode();
    await prisma.invitationCode.create({
      data: {
        pollId: poll.id,
        codeDigest: hashInvitationCode(poll.id, code),
        batchId: "b-rollback",
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const bad = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: otherPoll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: code,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("198.51.100.88"),
      voterSessionId: "inv-rb-bad",
    });
    expect(!bad.ok && bad.code).toBe("INVALID_CANDIDATE");

    const invRecord = await prisma.invitationCode.findFirstOrThrow({
      where: { pollId: poll.id },
    });
    expect(invRecord.redeemedAt).toBeNull();

    const good = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        invitationCode: code,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("198.51.100.88"),
      voterSessionId: "inv-rb-good",
    });
    expect(good.ok).toBe(true);
  });
});

describe("T08b, T12b, T13b: Close race, injected-field rejection & consent safety", () => {
  it("T08b: close racing concurrent vote submission keeps final tally exact and stable", async () => {
    const poll = await createTestPoll();

    const closeTx = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Poll" WHERE "id" = ${poll.id} FOR UPDATE`;
      await tx.poll.update({
        where: { id: poll.id },
        data: { status: "CLOSED", closedAt: new Date() },
      });
    });

    const votePromises = Array.from({ length: 5 }, (_, i) =>
      submitVote({
        pollSlug: poll.slug,
        rawBody: {
          candidateId: poll.candidates[i % 3].id,
          idempotencyKey: randKey(),
          turnstileToken: "test-valid-token",
        },
        headers: testHeaders(`203.0.115.${10 + i}`),
        voterSessionId: `race-close-${i}`,
        skipRateLimitForDirectUnitTest: true,
      })
    );

    const [, ...voteResults] = await Promise.all([closeTx, ...votePromises]);
    const acceptedCount = voteResults.filter((r) => r.ok).length;
    const rejectedClosed = voteResults.filter(
      (r) => !r.ok && r.code === "POLL_CLOSED"
    ).length;

    expect(acceptedCount + rejectedClosed).toBe(5);
    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(
      acceptedCount
    );

    // Any subsequent vote after close MUST be rejected.
    const lateVote = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.115.99"),
      voterSessionId: "race-late",
    });
    expect(!lateVote.ok && lateVote.code).toBe("POLL_CLOSED");
  });

  it("T12b: rejects injected extra fields and keeps non-consented opinion hidden from public", async () => {
    const poll = await createTestPoll({ opinionMode: "MODERATED_PUBLIC" });

    const injected = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
        voteWeight: 100,
        ip: "1.1.1.1",
      },
      headers: testHeaders("203.0.116.1"),
      voterSessionId: "inj-1",
    });
    expect(!injected.ok && injected.code).toBe("INVALID_INPUT");

    const ok = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        opinion: "Private admin-only feedback",
        publicConsent: false,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.116.2"),
      voterSessionId: "priv-op",
    });
    expect(ok.ok).toBe(true);

    const op = await prisma.opinion.findFirstOrThrow({ where: { pollId: poll.id } });
    expect(op.publicConsent).toBe(false);

    // Even if moderationState were accidentally set to APPROVED, snapshot excludes non-consented notes!
    await prisma.opinion.update({
      where: { id: op.id },
      data: { moderationState: "APPROVED" },
    });
    const snap = await getPublicPollSnapshot({ slug: poll.slug });
    expect(snap?.publicOpinions).toHaveLength(0);
  });
});

describe("T08, T10, T11, T12, T13: Boundaries, activity cap, visibility privacy, opinions & DB triggers", () => {
  it("T08: rejects scheduled, paused, and expired polls", async () => {
    const now = new Date();
    const future = await createTestPoll({
      status: "SCHEDULED",
      startsAt: new Date(now.getTime() + 600_000),
      endsAt: new Date(now.getTime() + 3600_000),
    });
    const paused = await createTestPoll({ status: "PAUSED" });
    const expired = await createTestPoll({
      status: "LIVE",
      startsAt: new Date(now.getTime() - 7200_000),
      endsAt: new Date(now.getTime() - 1000),
    });

    const rFuture = await submitVote({
      pollSlug: future.slug,
      rawBody: { candidateId: future.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: testHeaders("198.51.100.1"),
      voterSessionId: "t8-1",
    });
    const rPaused = await submitVote({
      pollSlug: paused.slug,
      rawBody: { candidateId: paused.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: testHeaders("198.51.100.2"),
      voterSessionId: "t8-2",
    });
    const rExpired = await submitVote({
      pollSlug: expired.slug,
      rawBody: { candidateId: expired.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: testHeaders("198.51.100.3"),
      voterSessionId: "t8-3",
    });

    expect(!rFuture.ok && rFuture.code).toBe("POLL_NOT_STARTED");
    expect(!rPaused.ok && rPaused.code).toBe("POLL_PAUSED");
    expect(!rExpired.ok && rExpired.code).toBe("POLL_CLOSED");
  });

  it("T10: 25 distinct ballots show only newest 20 rows (including consecutive same candidate)", async () => {
    const poll = await createTestPoll();
    for (let i = 0; i < 25; i += 1) {
      const res = await submitVote({
        pollSlug: poll.slug,
        rawBody: {
          candidateId: poll.candidates[0].id, // intentionally all identical
          idempotencyKey: randKey(),
          turnstileToken: "test-valid-token",
        },
        headers: testHeaders(`203.0.114.${i + 1}`),
        voterSessionId: `t10-s-${i}`,
        skipRateLimitForDirectUnitTest: true,
      });
      expect(res.ok).toBe(true);
    }

    const snap = await getPublicPollSnapshot({ slug: poll.slug });
    expect(snap?.results?.totalVotes).toBe(25);
    expect(snap?.activity.items).toHaveLength(20);
    const uniqueKeys = new Set(snap?.activity.items.map((x) => x.displayKey));
    expect(uniqueKeys.size).toBe(20);
  });

  it("T11: AFTER_VOTING unlocks ONLY via valid receipt cookie, never via IP match", async () => {
    const poll = await createTestPoll({ resultVisibility: "AFTER_VOTING" });
    const voteRes = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.150"),
      voterSessionId: "receipt-owner",
    });
    expect(voteRes.ok).toBe(true);

    // Unverified visitor / second shared-IP browser (no receipt token)
    const hiddenSnap = await getPublicPollSnapshot({
      slug: poll.slug,
      rawReceiptToken: null,
    });
    expect(hiddenSnap?.resultsVisible).toBe(false);
    expect(hiddenSnap?.results).toBeNull();
    expect(hiddenSnap?.activity.items).toHaveLength(0);
    expect(hiddenSnap?.candidates[0].votes).toBeUndefined();

    // Receipt holder unlocks results
    if (voteRes.ok) {
      const unlockedSnap = await getPublicPollSnapshot({
        slug: poll.slug,
        rawReceiptToken: voteRes.receiptToken,
      });
      expect(unlockedSnap?.resultsVisible).toBe(true);
      expect(unlockedSnap?.results?.totalVotes).toBe(1);
    }
  });

  it("T11: AFTER_CLOSE hides all running result signals and candidate activity until closed", async () => {
    const poll = await createTestPoll({
      resultVisibility: "AFTER_CLOSE",
      activityMode: "LIVE_20",
    });
    await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.160"),
      voterSessionId: "ac-1",
    });

    const snap = await getPublicPollSnapshot({ slug: poll.slug });
    expect(snap?.resultsVisible).toBe(false);
    expect(snap?.results).toBeNull();
    expect(snap?.activity.visible).toBe(false);
    expect(snap?.activity.items).toHaveLength(0);
  });

  it("T12: supports Hindi opinion, 500 chars ok, 501 rejected, moderation never changes vote count", async () => {
    const poll = await createTestPoll({ opinionMode: "MODERATED_PUBLIC" });

    const tooLong = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        opinion: "अ".repeat(501),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.170"),
      voterSessionId: "op-long",
    });
    expect(!tooLong.ok && tooLong.code).toBe("OPINION_TOO_LONG");

    const okHindi = await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        opinion: "बहुत बढ़िया आयोजन! " + "क".repeat(480),
        publicConsent: true,
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.171"),
      voterSessionId: "op-hi",
    });
    expect(okHindi.ok).toBe(true);

    const opinion = await prisma.opinion.findFirst({ where: { pollId: poll.id } });
    expect(opinion).not.toBeNull();
    // Approve and then remove opinion; ballot count stays 1!
    await prisma.opinion.update({
      where: { id: opinion!.id },
      data: { moderationState: "APPROVED" },
    });
    await prisma.opinion.update({
      where: { id: opinion!.id },
      data: { moderationState: "REMOVED", body: "[Removed]" },
    });
    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it("T13: PostgreSQL triggers block Ballot mutation, AuditLog deletion, and live Candidate edits", async () => {
    const poll = await createTestPoll();
    await submitVote({
      pollSlug: poll.slug,
      rawBody: {
        candidateId: poll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
      },
      headers: testHeaders("203.0.113.180"),
      voterSessionId: "trg-1",
    });

    const ballot = await prisma.ballot.findFirstOrThrow({ where: { pollId: poll.id } });
    await expect(
      prisma.ballot.delete({ where: { id: ballot.id } })
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.candidate.update({
        where: { id: poll.candidates[0].id },
        data: { name: "Tampered" },
      })
    ).rejects.toThrow(/published/i);

    const audit = await prisma.adminAuditLog.create({
      data: { action: "TEST_IMMUTABILITY", pollId: poll.id },
    });
    await expect(
      prisma.adminAuditLog.delete({ where: { id: audit.id } })
    ).rejects.toThrow(/append-only/i);
  });
});
