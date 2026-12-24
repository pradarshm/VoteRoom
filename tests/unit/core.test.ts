import { describe, expect, it, afterEach } from "vitest";
import sharp from "sharp";
import { canonicalizeIp, deriveEligibilityKey, resolveClientIp } from "@/lib/ip";
import { computeTally, getEffectivePollStatus, stableShuffle } from "@/lib/tally";
import { validateEnv } from "@/lib/env";
import {
  computeSubmissionPayloadHash,
  decryptMfaSecret,
  encryptMfaSecret,
  hashInvitationCode,
  hashPassword,
  verifyPassword,
} from "@/lib/crypto";
import { escapeCsvCell } from "@/lib/http";
import { processAndStoreImage } from "@/lib/uploads";
import {
  computeDeviceCookieMaxAgeSeconds,
  deriveDeviceEligibilityKey,
  issueDeviceCredential,
  parseCookieFromHeader,
  verifyDeviceCredential,
} from "@/lib/device-credential";

const origEnv = { ...process.env };

afterEach(() => {
  process.env = { ...origEnv };
});

describe("T05: IP canonicalization & trusted proxy resolution", () => {
  it("normalizes IPv4, IPv6, and IPv4-mapped IPv6 consistently", () => {
    expect(canonicalizeIp("203.0.113.10")).toBe("203.0.113.10");
    expect(canonicalizeIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(canonicalizeIp("  2001:0db8:0000:0000::0001 ")).toBe(
      canonicalizeIp("2001:db8::1")
    );
    expect(canonicalizeIp("[2001:DB8::1]%en0")).toBe(
      canonicalizeIp("2001:db8::1")
    );
    expect(canonicalizeIp("not-an-ip")).toBeNull();
  });

  it("ignores arbitrary X-Forwarded-For and honors socket IP in direct mode", () => {
    process.env.TRUSTED_PROXY_MODE = "none";
    const h = new Headers({
      "x-forwarded-for": "1.2.3.4",
      "x-voteroom-socket-ip": "198.51.100.7",
    });
    const resolved = resolveClientIp(h);
    expect(resolved.ip).toBe("198.51.100.7");
    expect(resolved.source).toBe("socket");
  });

  it("accepts gateway header only when marked authenticated by server boundary", () => {
    process.env.TRUSTED_PROXY_MODE = "gateway";
    const untrusted = resolveClientIp(
      new Headers({
        "x-voteroom-verified-ip": "203.0.113.99",
        "x-forwarded-for": "1.1.1.1",
      })
    );
    expect(untrusted.ip).toBeNull();
    expect(untrusted.source).toBe("unavailable");

    const trusted = resolveClientIp(
      new Headers({
        "x-voteroom-verified-ip": "::ffff:203.0.113.99",
        "x-voteroom-gateway-authenticated": "true",
      })
    );
    expect(trusted.ip).toBe("203.0.113.99");
    expect(trusted.source).toBe("gateway");
  });

  it("produces identical HMAC key for equivalent IPv6 representations and distinct keys per poll", () => {
    process.env.ELIGIBILITY_HMAC_SECRET_V1 = "a".repeat(64);
    const k1 = deriveEligibilityKey({
      pollId: "poll-1",
      canonicalIp: "2001:0db8::1",
      secretVersion: 1,
    });
    const k2 = deriveEligibilityKey({
      pollId: "poll-1",
      canonicalIp: "2001:db8:0:0:0:0:0:1",
      secretVersion: 1,
    });
    const k3 = deriveEligibilityKey({
      pollId: "poll-2",
      canonicalIp: "2001:db8::1",
      secretVersion: 1,
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("blocks local test IP adapter in production mode", () => {
    Object.assign(process.env, {
      NODE_ENV: "production",
      ENABLE_LOCAL_TEST_IP_ADAPTER: "true",
      LOCAL_TEST_IP_ADAPTER_SECRET: "s".repeat(32),
    });
    const res = resolveClientIp(
      new Headers({
        "x-voteroom-test-ip": "8.8.8.8",
        "x-voteroom-test-secret": "s".repeat(32),
        "x-voteroom-socket-ip": "198.51.100.5",
      })
    );
    expect(res.ip).toBe("198.51.100.5");
    expect(res.source).toBe("socket");
  });

  it("allows vercel edge IP header only when VERCEL=1 runtime flag is set", () => {
    process.env.TRUSTED_PROXY_MODE = "vercel";
    delete process.env.VERCEL;
    const outside = resolveClientIp(
      new Headers({ "x-vercel-forwarded-for": "203.0.113.55, 10.0.0.1" })
    );
    expect(outside.ip).toBeNull();

    process.env.VERCEL = "1";
    const onVercel = resolveClientIp(
      new Headers({ "x-vercel-forwarded-for": "::ffff:203.0.113.55, 10.0.0.1" })
    );
    expect(onVercel.ip).toBe("203.0.113.55");
    expect(onVercel.source).toBe("gateway");
  });
});

describe("T13: Production environment guardrails", () => {
  const baseProd: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    APP_URL: "https://vote.example.org",
    DATABASE_URL: "postgresql://u:p@db:5432/vr",
    REDIS_URL: "redis://redis:6379/0",
    ELIGIBILITY_HMAC_SECRET_V1: "a".repeat(64),
    SESSION_HMAC_SECRET: "b".repeat(64),
    MFA_ENCRYPTION_KEY: "c".repeat(64),
    TURNSTILE_MODE: "live",
    TURNSTILE_SITE_KEY: "0x4AAAAAAArealSiteKey",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAArealSecretKey",
    REQUIRE_ADMIN_MFA: "true",
    TRUSTED_PROXY_MODE: "gateway",
    TRUSTED_PROXY_SECRET: "p".repeat(32),
  };

  it("accepts a hardened production configuration", () => {
    expect(() => validateEnv(baseProd)).not.toThrow();
  });

  it("rejects test/disabled Turnstile, missing MFA, or test IP adapter in production", () => {
    expect(() => validateEnv({ ...baseProd, TURNSTILE_MODE: "disabled" })).toThrow();
    expect(() => validateEnv({ ...baseProd, TURNSTILE_MODE: "test" })).toThrow();
    expect(() =>
      validateEnv({ ...baseProd, TURNSTILE_SITE_KEY: "1x00000000000000000000AA" })
    ).toThrow();
    expect(() => validateEnv({ ...baseProd, REQUIRE_ADMIN_MFA: "false" })).toThrow();
    expect(() =>
      validateEnv({ ...baseProd, ENABLE_LOCAL_TEST_IP_ADAPTER: "true" })
    ).toThrow();
  });
});

describe("T10: Tally, percentages, ranking, ties & rounding", () => {
  it("handles zero votes with 0.0% and no leader/winner", () => {
    const res = computeTally(
      [
        { id: "a", name: "A", votes: 0, sortOrder: 0 },
        { id: "b", name: "B", votes: 0, sortOrder: 1 },
      ],
      { isClosed: true }
    );
    expect(res.totalVotes).toBe(0);
    expect(res.leaderIds).toEqual([]);
    expect(res.winnerIds).toEqual([]);
    expect(res.leaderboard.every((c) => c.percentageLabel === "0.0%")).toBe(true);
  });

  it("computes exact 5-3-2 split as 50.0%, 30.0%, 20.0%", () => {
    const res = computeTally(
      [
        { id: "a", name: "A", votes: 5, sortOrder: 0 },
        { id: "b", name: "B", votes: 3, sortOrder: 1 },
        { id: "c", name: "C", votes: 2, sortOrder: 2 },
      ],
      { isClosed: false }
    );
    expect(res.totalVotes).toBe(10);
    expect(res.leaderboard.map((x) => x.percentageLabel)).toEqual([
      "50.0%",
      "30.0%",
      "20.0%",
    ]);
    expect(res.leadMargin).toBe(2);
    expect(res.hasRoundingDifference).toBe(false);
    expect(res.winnerIds).toEqual([]);
  });

  it("assigns shared ranks and joint winners on ties when closed", () => {
    const res = computeTally(
      [
        { id: "a", name: "A", votes: 4, sortOrder: 0 },
        { id: "b", name: "B", votes: 4, sortOrder: 1 },
        { id: "c", name: "C", votes: 2, sortOrder: 2 },
      ],
      { isClosed: true }
    );
    expect(res.isTieForLead).toBe(true);
    expect(res.leaderboard.map((x) => x.rank)).toEqual([1, 1, 3]);
    expect(res.winnerIds).toEqual(["a", "b"]);
    expect(res.leadMargin).toBe(0);
  });

  it("flags rounding differences on 1-1-1 split (99.9%)", () => {
    const res = computeTally(
      [
        { id: "a", name: "A", votes: 1, sortOrder: 0 },
        { id: "b", name: "B", votes: 1, sortOrder: 1 },
        { id: "c", name: "C", votes: 1, sortOrder: 2 },
      ],
      { isClosed: false }
    );
    expect(res.percentageSum).toBe(99.9);
    expect(res.hasRoundingDifference).toBe(true);
  });
});

describe("T08: Effective status time boundaries", () => {
  const start = new Date("2026-12-24T10:00:00.000Z");
  const end = new Date("2026-12-24T12:00:00.000Z");

  it("enforces start <= now < end strictly", () => {
    expect(
      getEffectivePollStatus(
        { status: "SCHEDULED", startsAt: start, endsAt: end },
        new Date(start.getTime() - 1)
      )
    ).toBe("SCHEDULED");
    expect(
      getEffectivePollStatus(
        { status: "SCHEDULED", startsAt: start, endsAt: end },
        start
      )
    ).toBe("LIVE");
    expect(
      getEffectivePollStatus(
        { status: "LIVE", startsAt: start, endsAt: end },
        end
      )
    ).toBe("CLOSED");
    expect(
      getEffectivePollStatus(
        { status: "PAUSED", startsAt: start, endsAt: end },
        new Date(end.getTime() - 1000)
      )
    ).toBe("PAUSED");
    expect(
      getEffectivePollStatus(
        { status: "PAUSED", startsAt: start, endsAt: end },
        end
      )
    ).toBe("CLOSED");
  });
});

describe("Security helpers: crypto, CSV injection, uploads, shuffle", () => {
  it("hashes and verifies Argon2id passwords", async () => {
    const hash = await hashPassword("StrongTestPass!2026");
    expect(await verifyPassword(hash, "StrongTestPass!2026")).toBe(true);
    expect(await verifyPassword(hash, "WrongPass")).toBe(false);
  });

  it("encrypts and decrypts MFA secrets with AES-256-GCM", () => {
    process.env.MFA_ENCRYPTION_KEY = "k".repeat(64);
    const enc = encryptMfaSecret("JBSWY3DPEHPK3PXP");
    expect(enc).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptMfaSecret(enc)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("hashes invitation codes per poll and payload digests differentiate choices", () => {
    process.env.SESSION_HMAC_SECRET = "s".repeat(64);
    expect(hashInvitationCode("p1", "abcd-1234")).toBe(
      hashInvitationCode("p1", "ABCD1234")
    );
    expect(hashInvitationCode("p1", "abcd-1234")).not.toBe(
      hashInvitationCode("p2", "abcd-1234")
    );
    const h1 = computeSubmissionPayloadHash({
      pollId: "p1",
      sessionKeyHash: "sess",
      idempotencyKey: "idem123456789012",
      candidateId: "cand-1",
      opinion: "",
      publicConsent: false,
    });
    const h2 = computeSubmissionPayloadHash({
      pollId: "p1",
      sessionKeyHash: "sess",
      idempotencyKey: "idem123456789012",
      candidateId: "cand-2",
      opinion: "",
      publicConsent: false,
    });
    expect(h1).not.toBe(h2);
  });

  it("prevents CSV spreadsheet formula injection", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(escapeCsvCell("+1+2")).toBe(`"'+1+2"`);
    expect(escapeCsvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(escapeCsvCell("Safe Name")).toBe(`"Safe Name"`);
  });

  it("rejects SVG/HTML uploads and re-encodes valid PNG into immutable WebP", async () => {
    process.env.UPLOAD_DIR = "./tmp/test-uploads";
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const svgRes = await processAndStoreImage(svg, "candidate");
    expect(svgRes.ok).toBe(false);

    const png = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 20, g: 40, b: 90, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const okRes = await processAndStoreImage(png, "candidate");
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.key).toMatch(/^[a-f0-9-]{36}\.webp$/i);
    }
  });

  it("produces stable deterministic shuffle per visitor seed", () => {
    const items = [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }, { id: "5" }];
    const s1 = stableShuffle(items, "visitor-A").map((x) => x.id);
    const s2 = stableShuffle(items, "visitor-A").map((x) => x.id);
    expect(s1).toEqual(s2);
    expect([...s1].sort()).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("Device / Browser credential helpers", () => {
  it("issues, verifies, rejects tampering, and enforces strict poll binding", () => {
    process.env.DEVICE_CREDENTIAL_HMAC_SECRET = "d".repeat(64);
    const cred = issueDeviceCredential("poll-room-a");
    const ok = verifyDeviceCredential("poll-room-a", cred.cookieValue);
    expect(ok.valid).toBe(true);
    if (ok.valid) expect(ok.credentialId).toBe(cred.credentialId);

    expect(verifyDeviceCredential("poll-room-a", "").valid).toBe(false);
    expect(verifyDeviceCredential("poll-room-b", cred.cookieValue).valid).toBe(false);

    const parts = cred.cookieValue.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
    expect(verifyDeviceCredential("poll-room-a", tampered).valid).toBe(false);
  });

  it("derives poll-bound eligibility keys distinct from Strict IP digests and parses cookies safely", () => {
    process.env.DEVICE_CREDENTIAL_HMAC_SECRET = "d".repeat(64);
    process.env.ELIGIBILITY_HMAC_SECRET_V1 = "a".repeat(64);
    const devA1 = deriveDeviceEligibilityKey({
      pollId: "poll-1",
      credentialId: "cred-123456789012345678901234",
      secretVersion: 1,
    });
    const devA2 = deriveDeviceEligibilityKey({
      pollId: "poll-1",
      credentialId: "cred-123456789012345678901234",
      secretVersion: 1,
    });
    const devB = deriveDeviceEligibilityKey({
      pollId: "poll-2",
      credentialId: "cred-123456789012345678901234",
      secretVersion: 1,
    });
    const ipKey = deriveEligibilityKey({
      pollId: "poll-1",
      canonicalIp: "198.51.100.1",
      secretVersion: 1,
    });
    expect(devA1).toBe(devA2);
    expect(devA1).not.toBe(devB);
    expect(devA1).not.toBe(ipKey);

    expect(
      parseCookieFromHeader("vr_lang=hi; vr_dev_abc=v1.id.sig; other=1", "vr_dev_abc")
    ).toBe("v1.id.sig");
    expect(parseCookieFromHeader("other=1", "vr_dev_abc")).toBeNull();

    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const far = new Date(Date.now() + 900 * 24 * 60 * 60 * 1000);
    expect(computeDeviceCookieMaxAgeSeconds(soon)).toBe(30 * 24 * 60 * 60);
    expect(computeDeviceCookieMaxAgeSeconds(far)).toBe(400 * 24 * 60 * 60);
  });
});
