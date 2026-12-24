import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://voteroom:voteroom_dev_password@127.0.0.1:5432/voteroom_test?schema=public";
const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL || "redis://127.0.0.1:6379/1";
const TEST_ADAPTER_SECRET = "test-adapter-secret-value-at-least-32-chars";

process.env.DATABASE_URL = TEST_DB_URL;
process.env.REDIS_URL = TEST_REDIS_URL;
process.env.ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION = "1";
process.env.ELIGIBILITY_HMAC_SECRET_V1 = "1".repeat(64);
process.env.DEVICE_CREDENTIAL_HMAC_SECRET = "4".repeat(64);
process.env.SESSION_HMAC_SECRET = "2".repeat(64);
process.env.MFA_ENCRYPTION_KEY = "3".repeat(64);
process.env.TRUSTED_PROXY_MODE = "none";
process.env.TURNSTILE_MODE = "test";
process.env.ENABLE_LOCAL_TEST_IP_ADAPTER = "true";
process.env.LOCAL_TEST_IP_ADAPTER_SECRET = TEST_ADAPTER_SECRET;

import { prisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { getDeviceCredentialCookieName } from "@/lib/config";
import { generateInvitationCode, hashInvitationCode } from "@/lib/crypto";
import { issueDeviceCredential, verifyDeviceCredential } from "@/lib/device-credential";
import { getPublicPollSnapshot } from "@/lib/polls";
import { submitVote } from "@/lib/vote";

function randKey(): string {
  return crypto.randomBytes(16).toString("hex");
}

function makeHeaders(params: {
  ip: string;
  cookie?: string;
  userAgent?: string;
}): Headers {
  const h = new Headers({
    "x-voteroom-test-ip": params.ip,
    "x-voteroom-test-secret": TEST_ADAPTER_SECRET,
  });
  if (params.cookie) h.set("cookie", params.cookie);
  if (params.userAgent) h.set("user-agent", params.userAgent);
  return h;
}

async function createRoom(
  votingMode: "STRICT_IP" | "DEVICE_BROWSER" | "INVITATION",
  targetStatus: "DRAFT" | "SCHEDULED" | "LIVE" | "PAUSED" | "CLOSED" = "LIVE"
) {
  const now = new Date();
  const slug = `vm-${votingMode.toLowerCase()}-${crypto.randomBytes(4).toString("hex")}`;
  const poll = await prisma.poll.create({
    data: {
      slug,
      title: `Mode Test ${slug}`,
      status: "DRAFT",
      votingMode,
      startsAt: new Date(now.getTime() - 60_000),
      endsAt: new Date(now.getTime() + 3600_000),
      eligibilitySecretVersion: 1,
      candidates: {
        create: [
          { name: "Choice A", sortOrder: 0 },
          { name: "Choice B", sortOrder: 1 },
        ],
      },
    },
    include: { candidates: { orderBy: { sortOrder: "asc" } } },
  });
  if (targetStatus !== "DRAFT") {
    await prisma.poll.update({ where: { id: poll.id }, data: { status: targetStatus } });
  }
  return { ...poll, status: targetStatus };
}

beforeAll(async () => {
  await prisma.$connect();
  const [{ db_name }] = await prisma.$queryRaw<Array<{ db_name: string }>>`
    SELECT current_database() AS db_name
  `;
  if (!db_name.endsWith("_test")) {
    throw new Error(`Refusing to run against non-test DB: ${db_name}`);
  }
  await getRedis().flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  getRedis().disconnect();
});

describe("Voting Security Modes (Strict IP, Device/Browser, Verified)", () => {
  it("M01 & M02: two browsers on same shared Wi-Fi IP with matching UA -> Strict=1, Device=2, Verified=2", async () => {
    const sharedIp = "198.51.100.42";
    const identicalUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";

    // Strict IP: 1 accepted, 2nd blocked
    const strictPoll = await createRoom("STRICT_IP");
    const s1 = await submitVote({
      pollSlug: strictPoll.slug,
      rawBody: { candidateId: strictPoll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, userAgent: identicalUa }),
      voterSessionId: "s1",
    });
    const s2 = await submitVote({
      pollSlug: strictPoll.slug,
      rawBody: { candidateId: strictPoll.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, userAgent: identicalUa }),
      voterSessionId: "s2",
    });
    expect(s1.ok).toBe(true);
    expect(!s2.ok && s2.code).toBe("DUPLICATE_IP");
    expect(await prisma.ballot.count({ where: { pollId: strictPoll.id } })).toBe(1);

    // Device / Browser: BOTH phones with identical UA on same shared IP accepted!
    const devicePoll = await createRoom("DEVICE_BROWSER");
    const credA = issueDeviceCredential(devicePoll.id);
    const credB = issueDeviceCredential(devicePoll.id);
    const cookieName = getDeviceCredentialCookieName(devicePoll.id);

    const d1 = await submitVote({
      pollSlug: devicePoll.slug,
      rawBody: { candidateId: devicePoll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, cookie: `${cookieName}=${credA.cookieValue}`, userAgent: identicalUa }),
      voterSessionId: "d1",
    });
    const d2 = await submitVote({
      pollSlug: devicePoll.slug,
      rawBody: { candidateId: devicePoll.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, cookie: `${cookieName}=${credB.cookieValue}`, userAgent: identicalUa }),
      voterSessionId: "d2",
    });
    expect(d1.ok).toBe(true);
    expect(d2.ok).toBe(true);
    expect(await prisma.ballot.count({ where: { pollId: devicePoll.id } })).toBe(2);

    // Verified (single-use invite): BOTH distinct codes on same shared IP accepted!
    const invPoll = await createRoom("INVITATION");
    const code1 = generateInvitationCode();
    const code2 = generateInvitationCode();
    await prisma.invitationCode.createMany({
      data: [
        { pollId: invPoll.id, codeDigest: hashInvitationCode(invPoll.id, code1), batchId: "b", expiresAt: new Date(Date.now() + 3600_000) },
        { pollId: invPoll.id, codeDigest: hashInvitationCode(invPoll.id, code2), batchId: "b", expiresAt: new Date(Date.now() + 3600_000) },
      ],
    });
    const v1 = await submitVote({
      pollSlug: invPoll.slug,
      rawBody: { candidateId: invPoll.candidates[0].id, idempotencyKey: randKey(), invitationCode: code1, turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, userAgent: identicalUa }),
      voterSessionId: "v1",
    });
    const v2 = await submitVote({
      pollSlug: invPoll.slug,
      rawBody: { candidateId: invPoll.candidates[1].id, idempotencyKey: randKey(), invitationCode: code2, turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, userAgent: identicalUa }),
      voterSessionId: "v2",
    });
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
    expect(await prisma.ballot.count({ where: { pollId: invPoll.id } })).toBe(2);
  });

  it("M03: same browser credential across new tab, new session, and Wi-Fi->mobile IP change stays blocked", async () => {
    const poll = await createRoom("DEVICE_BROWSER");
    const cred = issueDeviceCredential(poll.id);
    const cookie = `${getDeviceCredentialCookieName(poll.id)}=${cred.cookieValue}`;

    const wifiVote = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.10", cookie }),
      voterSessionId: "tab-1",
    });
    expect(wifiVote.ok).toBe(true);

    // Switch network (IP changes to mobile carrier) + open new tab (different sessionId)
    const mobileVote = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "203.0.113.99", cookie }),
      voterSessionId: "tab-2",
    });
    expect(mobileVote.ok).toBe(false);
    if (!mobileVote.ok) {
      expect(mobileVote.status).toBe(409);
      expect(mobileVote.code).toBe("DUPLICATE_DEVICE");
    }
    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it("M05: 20 concurrent submissions from one browser credential commit EXACTLY 1 ballot, 1 claim, 1 opinion", async () => {
    const poll = await createRoom("DEVICE_BROWSER");
    const cred = issueDeviceCredential(poll.id);
    const cookie = `${getDeviceCredentialCookieName(poll.id)}=${cred.cookieValue}`;

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        submitVote({
          pollSlug: poll.slug,
          rawBody: {
            candidateId: poll.candidates[i % 2].id,
            idempotencyKey: randKey(),
            opinion: `Device race note ${i}`,
            turnstileToken: "test-valid-token",
          },
          headers: makeHeaders({ ip: `198.51.100.${i + 1}`, cookie }),
          voterSessionId: `dev-race-${i}`,
          skipRateLimitForDirectUnitTest: true,
        })
      )
    );

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "DUPLICATE_DEVICE")).toHaveLength(19);
    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(1);
    expect(await prisma.eligibilityClaim.count({ where: { pollId: poll.id } })).toBe(1);
    expect(await prisma.opinion.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it("M06: room-scoped eligibility allows voting in a new room & rejects cross-room copied credential", async () => {
    const roomA = await createRoom("DEVICE_BROWSER");
    const roomB = await createRoom("DEVICE_BROWSER");
    const credA = issueDeviceCredential(roomA.id);
    const credB = issueDeviceCredential(roomB.id);

    // Vote in Room A
    const voteA = await submitVote({
      pollSlug: roomA.slug,
      rawBody: { candidateId: roomA.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.70", cookie: `${getDeviceCredentialCookieName(roomA.id)}=${credA.cookieValue}` }),
      voterSessionId: "ra",
    });
    expect(voteA.ok).toBe(true);

    // Forging Room A credential under Room B cookie name MUST fail signature poll-binding!
    expect(verifyDeviceCredential(roomB.id, credA.cookieValue).valid).toBe(false);
    const forgedB = await submitVote({
      pollSlug: roomB.slug,
      rawBody: { candidateId: roomB.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.70", cookie: `${getDeviceCredentialCookieName(roomB.id)}=${credA.cookieValue}` }),
      voterSessionId: "rb-forged",
    });
    expect(!forgedB.ok && forgedB.code).toBe("INVALID_DEVICE_CREDENTIAL");

    // Genuine Room B credential votes cleanly!
    const validB = await submitVote({
      pollSlug: roomB.slug,
      rawBody: { candidateId: roomB.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.70", cookie: `${getDeviceCredentialCookieName(roomB.id)}=${credB.cookieValue}` }),
      voterSessionId: "rb-valid",
    });
    expect(validB.ok).toBe(true);
  });

  it("M07: votingMode is locked by PostgreSQL trigger once published, and vote payload cannot override mode", async () => {
    const livePoll = await createRoom("DEVICE_BROWSER", "LIVE");
    await expect(
      prisma.poll.update({ where: { id: livePoll.id }, data: { votingMode: "STRICT_IP" } })
    ).rejects.toThrow(/locked after publication/i);

    const pausedPoll = await createRoom("STRICT_IP", "PAUSED");
    await expect(
      prisma.poll.update({ where: { id: pausedPoll.id }, data: { votingMode: "DEVICE_BROWSER" } })
    ).rejects.toThrow(/locked after publication/i);

    const overrideAttempt = await submitVote({
      pollSlug: livePoll.slug,
      rawBody: {
        candidateId: livePoll.candidates[0].id,
        idempotencyKey: randKey(),
        turnstileToken: "test-valid-token",
        votingMode: "STRICT_IP",
        deviceId: "client-supplied-fake-id",
      },
      headers: makeHeaders({ ip: "198.51.100.80" }),
      voterSessionId: "override-1",
    });
    expect(!overrideAttempt.ok && overrideAttempt.code).toBe("INVALID_INPUT");
  });

  it("M08: missing or tampered browser cookie fails cleanly without silent fallback to Strict IP", async () => {
    const poll = await createRoom("DEVICE_BROWSER");
    const missing = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.90" }),
      voterSessionId: "no-cookie",
    });
    expect(!missing.ok && missing.code).toBe("DEVICE_CREDENTIAL_REQUIRED");

    const tampered = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({
        ip: "198.51.100.90",
        cookie: `${getDeviceCredentialCookieName(poll.id)}=v1.tamperedvalue12345678901234.badsignature1234567890123456789012345`,
      }),
      voterSessionId: "bad-cookie",
    });
    expect(!tampered.ok && tampered.code).toBe("INVALID_DEVICE_CREDENTIAL");

    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(0);
    const metric = await prisma.pollMetricEvent.findFirst({
      where: { pollId: poll.id, eventType: "MISSING_DEVICE_CREDENTIAL" },
    });
    expect(metric?.count).toBe(2);
  });

  it("M09: high burst from one shared Wi-Fi IP flags SUSPICIOUS_BURST without blocking genuine credentials", async () => {
    const poll = await createRoom("DEVICE_BROWSER");
    const sharedIp = "203.0.113.222";
    const cookieName = getDeviceCredentialCookieName(poll.id);

    for (let i = 0; i < 11; i += 1) {
      const cred = issueDeviceCredential(poll.id);
      const res = await submitVote({
        pollSlug: poll.slug,
        rawBody: { candidateId: poll.candidates[i % 2].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
        headers: makeHeaders({ ip: sharedIp, cookie: `${cookieName}=${cred.cookieValue}` }),
        voterSessionId: `burst-${i}`,
      });
      expect(res.ok).toBe(true);
    }

    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(11);
    const burstMetric = await prisma.pollMetricEvent.findFirst({
      where: { pollId: poll.id, eventType: "SUSPICIOUS_BURST" },
    });
    expect(burstMetric?.count).toBe(1);
  });

  it("M10: idempotent replay recovery works cleanly in Device / Browser mode", async () => {
    const poll = await createRoom("DEVICE_BROWSER");
    const cred = issueDeviceCredential(poll.id);
    const cookie = `${getDeviceCredentialCookieName(poll.id)}=${cred.cookieValue}`;
    const idem = randKey();

    const first = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: idem, turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.130", cookie }),
      voterSessionId: "idem-dev",
    });
    const replay = await submitVote({
      pollSlug: poll.slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: idem, turnstileToken: "test-expired-token" },
      headers: makeHeaders({ ip: "203.0.113.130", cookie }),
      voterSessionId: "idem-dev",
    });

    expect(first.ok).toBe(true);
    expect(replay.ok && replay.replay).toBe(true);
    expect(await prisma.ballot.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it("M04: clearing site data / fresh private context -> Strict IP blocks, Verified rejects spent code, Device best-effort accepts new credential", async () => {
    const sharedIp = "198.51.100.211";

    // Strict IP: clearing cookies / fresh browser STILL blocked by same IP
    const strictPoll = await createRoom("STRICT_IP");
    const sFirst = await submitVote({
      pollSlug: strictPoll.slug,
      rawBody: { candidateId: strictPoll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp }),
      voterSessionId: "before-clear-s",
    });
    const sAfterClear = await submitVote({
      pollSlug: strictPoll.slug,
      rawBody: { candidateId: strictPoll.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp }), // no cookies, fresh session
      voterSessionId: "fresh-incognito-s",
    });
    expect(sFirst.ok).toBe(true);
    expect(!sAfterClear.ok && sAfterClear.code).toBe("DUPLICATE_IP");

    // Verified: clearing cookies, fresh session, AND changing IP STILL rejects spent code
    const invPoll = await createRoom("INVITATION");
    const code = generateInvitationCode();
    await prisma.invitationCode.create({
      data: {
        pollId: invPoll.id,
        codeDigest: hashInvitationCode(invPoll.id, code),
        batchId: "m04",
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const vFirst = await submitVote({
      pollSlug: invPoll.slug,
      rawBody: { candidateId: invPoll.candidates[0].id, idempotencyKey: randKey(), invitationCode: code, turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp }),
      voterSessionId: "before-clear-v",
    });
    const vAfterClear = await submitVote({
      pollSlug: invPoll.slug,
      rawBody: { candidateId: invPoll.candidates[1].id, idempotencyKey: randKey(), invitationCode: code, turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "203.0.113.211" }),
      voterSessionId: "fresh-incognito-v",
    });
    expect(vFirst.ok).toBe(true);
    expect(!vAfterClear.ok && vAfterClear.code).toBe("DUPLICATE_INVITATION");

    // Device / Browser (documented best-effort limitation): fresh credential after clearing site data is accepted
    const devPoll = await createRoom("DEVICE_BROWSER");
    const cookieName = getDeviceCredentialCookieName(devPoll.id);
    const oldCred = issueDeviceCredential(devPoll.id);
    const newCred = issueDeviceCredential(devPoll.id);
    const dFirst = await submitVote({
      pollSlug: devPoll.slug,
      rawBody: { candidateId: devPoll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, cookie: `${cookieName}=${oldCred.cookieValue}` }),
      voterSessionId: "before-clear-d",
    });
    const dFreshProfile = await submitVote({
      pollSlug: devPoll.slug,
      rawBody: { candidateId: devPoll.candidates[1].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: sharedIp, cookie: `${cookieName}=${newCred.cookieValue}` }),
      voterSessionId: "fresh-incognito-d",
    });
    expect(dFirst.ok).toBe(true);
    expect(dFreshProfile.ok).toBe(true);
  });

  it("M11: AFTER_VOTING results unlock strictly via voter's own receipt cookie, never leaked to another browser on same IP", async () => {
    const now = new Date();
    const slug = `vm-receipt-${crypto.randomBytes(4).toString("hex")}`;
    const poll = await prisma.poll.create({
      data: {
        slug,
        title: `Receipt Isolation ${slug}`,
        status: "DRAFT",
        votingMode: "DEVICE_BROWSER",
        resultVisibility: "AFTER_VOTING",
        activityMode: "LIVE_20",
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 3600_000),
        eligibilitySecretVersion: 1,
        candidates: {
          create: [
            { name: "Option One", sortOrder: 0 },
            { name: "Option Two", sortOrder: 1 },
          ],
        },
      },
      include: { candidates: { orderBy: { sortOrder: "asc" } } },
    });
    await prisma.poll.update({ where: { id: poll.id }, data: { status: "LIVE" } });

    const credA = issueDeviceCredential(poll.id);
    const voteA = await submitVote({
      pollSlug: slug,
      rawBody: { candidateId: poll.candidates[0].id, idempotencyKey: randKey(), turnstileToken: "test-valid-token" },
      headers: makeHeaders({ ip: "198.51.100.240", cookie: `${getDeviceCredentialCookieName(poll.id)}=${credA.cookieValue}` }),
      voterSessionId: "receipt-a",
    });
    expect(voteA.ok).toBe(true);
    if (!voteA.ok) return;

    // Voter A with receipt sees results & activity
    const snapA = await getPublicPollSnapshot({ slug, rawReceiptToken: voteA.receiptToken });
    expect(snapA?.resultsVisible).toBe(true);
    expect(snapA?.results?.totalVotes).toBe(1);
    expect(snapA?.activity.items).toHaveLength(1);

    // Voter B on the SAME IP without Voter A's receipt sees NO counts, NO ranks, NO activity
    const snapB = await getPublicPollSnapshot({ slug, rawReceiptToken: null });
    expect(snapB?.resultsVisible).toBe(false);
    expect(snapB?.results).toBeNull();
    expect(snapB?.activity.items).toHaveLength(0);
    expect(snapB?.candidates.every((c) => c.votes === undefined && c.percentage === undefined)).toBe(true);
  });
});
