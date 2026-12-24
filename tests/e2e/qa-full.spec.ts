import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/crypto";

const SCREENSHOT_DIR = path.resolve(process.cwd(), "test-results/screenshots");

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnv();
const prisma = new PrismaClient();
const testIpSecret = process.env.LOCAL_TEST_IP_ADAPTER_SECRET || "";
const runId = crypto.randomBytes(3).toString("hex");
const adminEmail = `qa-owner-${runId}@voteroom.local`;
const adminPassword = `QaStrongPass!${runId}2026`;
let adminId = "";

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const admin = await prisma.adminUser.create({
    data: {
      name: "QA Owner",
      email: adminEmail,
      passwordHash: await hashPassword(adminPassword),
      role: "OWNER",
      mfaEnabled: false,
      isActive: true,
    },
  });
  adminId = admin.id;
});

test.afterAll(async () => {
  if (adminId) {
    await prisma.adminUser
      .update({ where: { id: adminId }, data: { isActive: false } })
      .catch(() => {});
  }
  await prisma.$disconnect();
});

test("QA T01/T13: Unauthorized API matrix, CSP headers, invalid uploads & session expiry", async ({
  browser,
  request,
}) => {
  // Verify CSP and defensive headers on public pages
  const homeRes = await request.get("/");
  expect(homeRes.status()).toBe(200);
  expect(homeRes.headers()["content-security-policy"]).toContain("challenges.cloudflare.com");
  expect(homeRes.headers()["x-content-type-options"]).toBe("nosniff");
  expect(homeRes.headers()["x-frame-options"]).toBe("DENY");

  // Unauthenticated admin API endpoints MUST return 401
  const fakePollId = "00000000-0000-4000-a000-000000000000";
  for (const endpoint of [
    "/api/admin/polls",
    "/api/admin/audit",
    `/api/admin/polls/${fakePollId}/export`,
    `/api/admin/polls/${fakePollId}/opinions`,
  ]) {
    const res = await request.get(endpoint);
    expect(res.status(), endpoint).toBe(401);
  }
  const uploadUnauth = await request.post("/api/admin/uploads");
  expect(uploadUnauth.status()).toBe(401);

  // Authenticated checks: invalid SVG upload rejected + expired session rejected
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto("/admin/login", { waitUntil: "networkidle" });
  await page.fill("#admin-email", adminEmail);
  await page.fill("#admin-password", adminPassword);
  await page.getByRole("button", { name: /^Sign in$/i }).click();
  await expect(page).toHaveURL(/\/admin$/);

  const svgUpload = await page.request.post("/api/admin/uploads", {
    multipart: {
      kind: "candidate",
      file: {
        name: "bad.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      },
    },
  });
  expect(svgUpload.status()).toBe(400);

  const fakeJpg = await page.request.post("/api/admin/uploads", {
    multipart: {
      kind: "candidate",
      file: {
        name: "spoof.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.from("<html><body>not an image</body></html>"),
      },
    },
  });
  expect(fakeJpg.status()).toBe(400);

  // Expire all sessions for this QA admin in DB -> next access must redirect/401
  await prisma.adminSession.updateMany({
    where: { adminId },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  const expiredApi = await page.request.get("/api/admin/polls");
  expect(expiredApi.status()).toBe(401);
  await page.goto("/admin", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/admin\/login/);

  await ctx.close();
});

test("QA T04, T05, T07, T09, T11, T15: Invitation UI, inline candidate edit, keyboard voting, lost-response recovery, offline SSE convergence & AFTER_CLOSE no-leak", async ({
  browser,
}) => {
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto("/admin/login", { waitUntil: "networkidle" });
  await adminPage.fill("#admin-email", adminEmail);
  await adminPage.fill("#admin-password", adminPassword);
  await adminPage.getByRole("button", { name: /^Sign in$/i }).click();
  await expect(adminPage).toHaveURL(/\/admin$/);

  // --- A. INVITATION MODE + INLINE EDIT CANDIDATE + LONG NAME + KEYBOARD VOTING ---
  const inviteSlug = `qa-invite-${runId}`;
  await adminPage.getByRole("button", { name: /New Poll/i }).click();
  await adminPage.getByPlaceholder("Best design for the club jersey?").fill(`QA Invite Poll ${runId}`);
  await adminPage.getByPlaceholder("club-jersey-design-2026").fill(inviteSlug);
  await adminPage.locator("form select").first().selectOption("INVITATION");
  await adminPage.getByRole("button", { name: /Create draft/i }).click();
  await expect(adminPage).toHaveURL(/\/admin\/polls\//);

  await adminPage.getByRole("button", { name: /Candidates/i }).click();
  await adminPage.getByPlaceholder("Candidate name (English)").fill("Short Option A");
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Short Option A" })).toBeVisible();

  // Exercise our new inline Edit Candidate UI!
  await adminPage.getByRole("button", { name: /^Edit$/i }).first().click();
  await adminPage.locator('input[value="Short Option A"]').fill(
    "Dr. Meera Subramanian — Extended Community Innovation Initiative"
  );
  await adminPage.getByRole("button", { name: /Save candidate/i }).click();
  await expect(
    adminPage.getByRole("heading", { name: /Dr\. Meera Subramanian/i })
  ).toBeVisible();

  await adminPage.getByPlaceholder("Candidate name (English)").fill("Option B");
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Option B" })).toBeVisible();

  // Generate 2 single-use invitation codes via UI
  await adminPage.getByRole("button", { name: /Invitations/i }).click();
  await adminPage.getByLabel("Number of codes").fill("2");
  await adminPage.getByRole("button", { name: /Generate batch/i }).click();
  await expect(adminPage.getByText(/One-time private download/i)).toBeVisible();

  const codeTexts = await adminPage.locator("div.font-mono.font-semibold").allTextContents();
  expect(codeTexts.length).toBeGreaterThanOrEqual(2);
  const code1 = codeTexts[0].trim();
  const code2 = codeTexts[1].trim();
  await adminPage.screenshot({
    path: path.join(SCREENSHOT_DIR, "qa-admin-invitations.png"),
    fullPage: false,
  });

  // Publish invitation poll
  await adminPage.getByRole("button", { name: /Publish Live/i }).click();
  await expect(adminPage.getByText(/Published polls are frozen/i)).toBeVisible();

  // Two distinct voters on the SAME shared Wi-Fi IP both vote using their distinct single-use codes!
  const sharedIp = "198.51.100.250";
  const v1Ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { "x-voteroom-test-ip": sharedIp, "x-voteroom-test-secret": testIpSecret },
  });
  const v1 = await v1Ctx.newPage();
  await v1.goto(`/p/${inviteSlug}`, { waitUntil: "networkidle" });

  // T15 Keyboard-only navigation & focus restoration check
  const firstRadio = v1.getByRole("radio", { name: /Dr\. Meera Subramanian/i });
  await firstRadio.focus();
  await v1.keyboard.press("ArrowRight");
  await expect(v1.getByRole("radio", { name: /Option B/i })).toBeFocused();
  await v1.keyboard.press("ArrowLeft");
  await expect(firstRadio).toBeFocused();
  await v1.keyboard.press("Enter");
  await expect(v1.getByRole("dialog")).toBeVisible();
  await v1.keyboard.press("Escape");
  await expect(v1.getByRole("dialog")).not.toBeVisible();
  await expect(firstRadio).toBeFocused();

  // T04 Lost response recovery in real browser UI: commit on server, abort browser response, retry safely!
  await firstRadio.click();
  await v1.fill("#vr-invitation-code", code1);
  let abortedOnce = false;
  await v1.route(`**/api/polls/${inviteSlug}/vote`, async (route) => {
    if (!abortedOnce) {
      abortedOnce = true;
      await route.fetch(); // actually commits on server!
      await route.abort("failed"); // simulate dropped Wi-Fi before response reaches browser
    } else {
      await route.continue();
    }
  });
  await v1.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(v1.getByText(/Checking whether your vote was saved/i)).toBeVisible();
  await v1.getByRole("button", { name: /Check status safely/i }).click();
  await expect(v1.getByRole("heading", { name: /Your vote has been recorded/i })).toBeVisible();
  await v1.getByRole("button", { name: /^Done$/i }).click();

  // Confirm DB has EXACTLY 1 ballot despite network drop & retry!
  const invPoll = await prisma.poll.findUniqueOrThrow({ where: { slug: inviteSlug } });
  expect(await prisma.ballot.count({ where: { pollId: invPoll.id } })).toBe(1);

  // Voter 2 on the EXACT SAME shared IP succeeds with code2!
  const v2Ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-voteroom-test-ip": sharedIp, "x-voteroom-test-secret": testIpSecret },
  });
  const v2 = await v2Ctx.newPage();
  await v2.goto(`/p/${inviteSlug}`, { waitUntil: "networkidle" });
  const overflowLongName = await v2.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflowLongName).toBe(false);

  await v2.getByRole("radio", { name: /Option B/i }).click();
  await v2.fill("#vr-invitation-code", code2);
  await v2.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(v2.getByRole("heading", { name: /Your vote has been recorded/i })).toBeVisible();

  // Verify T09 offline disconnect & reconnect convergence on v1
  await v1Ctx.setOffline(true);
  await v2.waitForTimeout(300);
  await v1Ctx.setOffline(false);
  await expect(v1.getByText(/Tied for the lead/i)).toBeVisible({ timeout: 8000 });

  await v1Ctx.close();
  await v2Ctx.close();

  // --- B. T05 Gateway Spoofed Header Rejection via Live HTTP ---
  const spoofPollSlug = `qa-spoof-${runId}`;
  const spoofPoll = await prisma.poll.create({
    data: {
      slug: spoofPollSlug,
      title: "QA Spoof Check",
      status: "DRAFT",
      votingMode: "STRICT_IP",
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      candidates: { create: [{ name: "X", sortOrder: 0 }, { name: "Y", sortOrder: 1 }] },
    },
    include: { candidates: true },
  });
  await prisma.poll.update({ where: { id: spoofPoll.id }, data: { status: "LIVE" } });

  const s1 = await adminPage.request.post(`/api/polls/${spoofPollSlug}/vote`, {
    headers: {
      "x-forwarded-for": "1.1.1.1",
      "x-voteroom-verified-ip": "1.1.1.1",
      "x-voteroom-socket-ip": "1.1.1.1",
    },
    data: { candidateId: spoofPoll.candidates[0].id, idempotencyKey: crypto.randomBytes(12).toString("hex") },
  });
  expect(s1.status()).toBe(201);

  const s2 = await adminPage.request.post(`/api/polls/${spoofPollSlug}/vote`, {
    headers: {
      "x-forwarded-for": "2.2.2.2",
      "x-voteroom-verified-ip": "2.2.2.2",
      "x-voteroom-socket-ip": "2.2.2.2",
    },
    data: { candidateId: spoofPoll.candidates[1].id, idempotencyKey: crypto.randomBytes(12).toString("hex") },
  });
  expect(s2.status()).toBe(409);
  expect((await s2.json()).error).toBe("DUPLICATE_IP");

  // --- C. T11 AFTER_CLOSE Privacy Leak Check (SSR HTML + Snapshot + SSE liveSignals: false) ---
  const hiddenSlug = `qa-hidden-${runId}`;
  const hiddenPoll = await prisma.poll.create({
    data: {
      slug: hiddenSlug,
      title: "QA Secret Tally",
      status: "DRAFT",
      votingMode: "STRICT_IP",
      resultVisibility: "AFTER_CLOSE",
      activityMode: "LIVE_20",
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3600_000),
      candidates: { create: [{ name: "SecretAlpha", sortOrder: 0 }, { name: "SecretBeta", sortOrder: 1 }] },
    },
    include: { candidates: true },
  });
  await prisma.poll.update({ where: { id: hiddenPoll.id }, data: { status: "LIVE" } });

  await adminPage.request.post(`/api/polls/${hiddenSlug}/vote`, {
    headers: { "x-voteroom-test-ip": "198.51.100.123", "x-voteroom-test-secret": testIpSecret },
    data: { candidateId: hiddenPoll.candidates[0].id, idempotencyKey: crypto.randomBytes(12).toString("hex") },
  });

  const html = await (await adminPage.request.get(`/p/${hiddenSlug}`)).text();
  expect(html).not.toContain('"percentageLabel":"100.0%"');
  expect(html).not.toContain('"totalVotes":1');
  expect(html).not.toContain('"votes":1');
  expect(html).toContain("Results are hidden until the poll closes");

  const snap = await (await adminPage.request.get(`/api/polls/${hiddenSlug}/snapshot`)).json();
  expect(snap.resultsVisible).toBe(false);
  expect(snap.results).toBeNull();
  expect(snap.activity.items).toHaveLength(0);

  // Verify SSE connected event suppresses liveSignals for hidden poll!
  const sseProbe = await fetch(`http://127.0.0.1:3000/api/polls/${hiddenSlug}/stream`);
  const reader = sseProbe.body!.getReader();
  const chunk = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  expect(chunk).toContain('"liveSignals":false');

  await adminCtx.close();
});
