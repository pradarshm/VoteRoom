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
const adminEmail = `modes-qa-${runId}@voteroom.local`;
const adminPassword = `ModesQaPass!${runId}2026`;
const slug = `modes-dev-${runId}`;
let adminId = "";
let createdPollId = "";

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const admin = await prisma.adminUser.create({
    data: {
      name: "Modes QA Owner",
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
  // Clean up ONLY the temporary QA records created by this test (never touch user data!).
  if (createdPollId) {
    await prisma.$transaction(async (tx) => {
      const ballotCount = await tx.ballot.count({ where: { pollId: createdPollId } });
      await tx.poll.update({ where: { id: createdPollId }, data: { status: "ARCHIVED" } }).catch(() => {});
      if (ballotCount === 0) {
        await tx.candidate.deleteMany({ where: { pollId: createdPollId } }).catch(() => {});
        await tx.poll.delete({ where: { id: createdPollId } }).catch(() => {});
      }
    });
  }
  if (adminId) {
    await prisma.adminUser.update({ where: { id: adminId }, data: { isActive: false } }).catch(() => {});
  }
  await prisma.$disconnect();
});

test("Voting Security Modes: 3-card admin selector, locked after publish, two simulated devices on same Wi-Fi IP vote independently, same browser blocked across tabs", async ({
  browser,
}) => {
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();

  await adminPage.goto("/admin/login", { waitUntil: "networkidle" });
  await adminPage.fill("#admin-email", adminEmail);
  await adminPage.fill("#admin-password", adminPassword);
  await adminPage.getByRole("button", { name: /^Sign in$/i }).click();
  await expect(adminPage).toHaveURL(/\/admin$/);

  // Open Create Draft modal and inspect 3-card Voting Security Mode picker
  await adminPage.getByRole("button", { name: /New Poll/i }).click();
  await expect(adminPage.getByText("Voting Security Mode")).toBeVisible();
  await expect(adminPage.getByText("Strict IP Based Voting")).toBeVisible();
  await expect(adminPage.getByText("Device / Browser Based Voting")).toBeVisible();
  await expect(adminPage.getByText("Verified Voting (Invite Code)")).toBeVisible();

  await adminPage.getByPlaceholder("Best design for the club jersey?").fill(`Shared Wi-Fi Demo ${runId}`);
  await adminPage.getByPlaceholder("club-jersey-design-2026").fill(slug);
  await adminPage.getByText("Device / Browser Based Voting").click();
  await adminPage.screenshot({
    path: path.join(SCREENSHOT_DIR, "modes-admin-create-modal.png"),
    fullPage: false,
  });
  await adminPage.getByRole("button", { name: /Create draft/i }).click();

  await expect(adminPage).toHaveURL(/\/admin\/polls\//);
  createdPollId = adminPage.url().split("/").pop() || "";

  // Add 2 candidates
  await adminPage.getByRole("button", { name: /Candidates/i }).click();
  await adminPage.getByPlaceholder("Candidate name (English)").fill("Hostel Team Alpha");
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Hostel Team Alpha" })).toBeVisible();

  await adminPage.getByPlaceholder("Candidate name (English)").fill("Hostel Team Beta");
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Hostel Team Beta" })).toBeVisible();

  // Publish live and verify Voting Security Mode is now locked with Duplicate as new room!
  await adminPage.getByRole("button", { name: /Publish Live/i }).click();
  await adminPage.getByRole("button", { name: /Settings & Rules/i }).click();
  const lockedNotice = adminPage.getByText(/Voting mode is locked after publication/i);
  await expect(lockedNotice).toBeVisible();
  await lockedNotice.scrollIntoViewIfNeeded();
  await adminPage.screenshot({
    path: path.join(SCREENSHOT_DIR, "modes-admin-editor-locked.png"),
    fullPage: false,
  });

  // Two isolated browser profiles simulating two separate phones on the SAME shared Wi-Fi IP!
  const sharedIp = "198.51.100.188";
  const phoneACtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-voteroom-test-ip": sharedIp, "x-voteroom-test-secret": testIpSecret },
  });
  const phoneBCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { "x-voteroom-test-ip": sharedIp, "x-voteroom-test-secret": testIpSecret },
  });

  const phoneA = await phoneACtx.newPage();
  const phoneB = await phoneBCtx.newPage();

  const waitCredA = phoneA.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  const waitCredB = phoneB.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  await phoneA.goto(`/p/${slug}`, { waitUntil: "domcontentloaded" });
  await phoneB.goto(`/p/${slug}`, { waitUntil: "domcontentloaded" });
  await Promise.all([waitCredA, waitCredB]);

  // Active rule badge visible above ballot
  await expect(phoneB.getByText(/Device \/ Browser \(best effort\)/i)).toBeVisible();
  await expect(phoneB.getByText(/Live updates on/i)).toBeVisible();
  await phoneB.screenshot({
    path: path.join(SCREENSHOT_DIR, "modes-public-device-browser.png"),
    fullPage: false,
  });

  // Phone A votes for Alpha (capture persistent browser credential cookie before & after reload)
  const waitReloadCredA = phoneA.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  await phoneA.reload({ waitUntil: "domcontentloaded" });
  await waitReloadCredA;
  const cookiesBeforeReload = await phoneACtx.cookies();
  const devCookieBefore = cookiesBeforeReload.find((c) => c.name.startsWith("vr_dev_"));
  expect(devCookieBefore).toBeDefined();
  expect(devCookieBefore?.httpOnly).toBe(true);

  const waitReloadCredA2 = phoneA.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  await phoneA.reload({ waitUntil: "domcontentloaded" });
  await waitReloadCredA2;
  const cookiesAfterReload = await phoneACtx.cookies();
  const devCookieAfter = cookiesAfterReload.find((c) => c.name.startsWith("vr_dev_"));
  expect(devCookieAfter?.value).toBe(devCookieBefore?.value);

  await phoneA.getByRole("radio", { name: /Vote for Hostel Team Alpha/i }).click();
  await phoneA.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(phoneA.getByRole("heading", { name: /Your vote has been recorded/i })).toBeVisible();
  await phoneA.getByRole("button", { name: /^Done$/i }).click();

  // Phone B sees live update to 1 vote via SSE!
  await expect(phoneB.getByText(/Leading by 1/i)).toBeVisible({ timeout: 6000 });

  // Phone A opens a NEW TAB inside same browser profile -> STILL blocked by persistent browser credential!
  const phoneATab2 = await phoneACtx.newPage();
  const waitCredTab2 = phoneATab2.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  await phoneATab2.goto(`/p/${slug}`, { waitUntil: "domcontentloaded" });
  await waitCredTab2;
  await phoneATab2.getByRole("radio", { name: /Vote for Hostel Team Beta/i }).click();
  await phoneATab2.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(
    phoneATab2.getByText(/A vote has already been recorded from this browser for this poll/i)
  ).toBeVisible();

  // Phone B (SAME shared Wi-Fi IP, separate browser profile!) votes for Beta -> ACCEPTED!
  await phoneB.getByRole("radio", { name: /Vote for Hostel Team Beta/i }).click();
  await phoneB.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(phoneB.getByRole("heading", { name: /Your vote has been recorded/i })).toBeVisible();
  await phoneB.getByRole("button", { name: /^Done$/i }).click();

  // Live tie 1-1 (50.0% / 50.0%) converges on BOTH phones!
  await expect(phoneA.getByText(/Tied for the lead/i)).toBeVisible({ timeout: 6000 });

  // Hindi switch shows localized Device / Browser badge!
  await phoneB.getByRole("button", { name: /Switch language to Hindi/i }).click();
  await expect(phoneB.getByText(/डिवाइस \/ ब्राउज़र \(बेस्ट एफ़र्ट\)/)).toBeVisible();
  await phoneB.screenshot({
    path: path.join(SCREENSHOT_DIR, "modes-public-device-hindi.png"),
    fullPage: false,
  });

  // Blocked cookies scenario: browser refuses to persist vr_dev_* cookie -> clear warning + disabled submit + 400 server rejection
  const blockedCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "x-voteroom-test-ip": "198.51.100.189", "x-voteroom-test-secret": testIpSecret },
  });
  await blockedCtx.route(`**/api/polls/${slug}/**`, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.endsWith("/device-credential") && req.method() === "POST") {
      await blockedCtx.clearCookies();
      const resp = await route.fetch({ headers: { ...req.headers(), cookie: "" } });
      await route.fulfill({ response: resp });
      return;
    }
    if (
      url.endsWith("/device-credential") ||
      url.endsWith("/snapshot")
    ) {
      const resp = await route.fetch();
      const headers = { ...resp.headers() };
      delete headers["set-cookie"];
      await route.fulfill({ response: resp, headers });
      return;
    }
    await route.continue();
  });
  const blockedPage = await blockedCtx.newPage();
  const waitBlockedCheck = blockedPage.waitForResponse(
    (r) => r.url().includes(`/api/polls/${slug}/device-credential`) && r.request().method() === "POST"
  );
  await blockedPage.goto(`/p/${slug}`, { waitUntil: "domcontentloaded" });
  await waitBlockedCheck;
  await expect(
    blockedPage.getByText(/Cookies appear to be blocked in this browser/i)
  ).toBeVisible();
  await blockedPage.getByRole("radio", { name: /Vote for Hostel Team Alpha/i }).click();
  await expect(blockedPage.getByRole("button", { name: /Confirm vote/i })).toBeDisabled();

  // Direct API submit without cookie also fails cleanly with 400 DEVICE_CREDENTIAL_REQUIRED
  const rawPoll = await prisma.poll.findUniqueOrThrow({
    where: { id: createdPollId },
    include: { candidates: { orderBy: { sortOrder: "asc" } } },
  });
  const forcedRes = await blockedPage.request.post(`/api/polls/${slug}/vote`, {
    headers: {
      "x-voteroom-test-ip": "198.51.100.189",
      "x-voteroom-test-secret": testIpSecret,
      cookie: "",
    },
    data: {
      candidateId: rawPoll.candidates[0].id,
      idempotencyKey: crypto.randomBytes(16).toString("hex"),
      turnstileToken: "",
    },
  });
  expect(forcedRes.status()).toBe(400);
  const forcedJson = (await forcedRes.json()) as { error?: string };
  expect(forcedJson.error).toBe("DEVICE_CREDENTIAL_REQUIRED");

  // Clean up test poll DB count check (still 2 — blocked attempt added zero ballots!)
  expect(await prisma.ballot.count({ where: { pollId: createdPollId } })).toBe(2);

  await blockedCtx.close();
  await phoneACtx.close();
  await phoneBCtx.close();
  await adminCtx.close();
});
