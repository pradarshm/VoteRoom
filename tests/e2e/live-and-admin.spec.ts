import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../src/lib/crypto";

const SCREENSHOT_DIR = path.resolve(process.cwd(), "test-results/screenshots");

// Load .env so test can read LOCAL_TEST_IP_ADAPTER_SECRET & create a temporary E2E admin.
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
const runId = crypto.randomBytes(3).toString("hex");
const adminEmail = `e2e-owner-${runId}@voteroom.local`;
const adminPassword = `E2eStrongPass!${runId}2026`;
const testIpSecret = process.env.LOCAL_TEST_IP_ADAPTER_SECRET || "";
const e2ePollSlug = `e2e-live-${runId}`;

let createdAdminId = "";
let tmpImgA = "";
let tmpImgB = "";

test.beforeAll(async () => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const tmpDir = path.resolve(process.cwd(), "tmp/e2e");
  fs.mkdirSync(tmpDir, { recursive: true });

  tmpImgA = path.join(tmpDir, "cand-a.png");
  tmpImgB = path.join(tmpDir, "cand-b.png");

  await sharp({
    create: { width: 400, height: 300, channels: 4, background: { r: 60, g: 90, b: 200, alpha: 1 } },
  })
    .png()
    .toFile(tmpImgA);

  await sharp({
    create: { width: 400, height: 300, channels: 4, background: { r: 30, g: 160, b: 130, alpha: 1 } },
  })
    .png()
    .toFile(tmpImgB);

  const hash = await hashPassword(adminPassword);
  const admin = await prisma.adminUser.create({
    data: {
      name: "E2E Owner",
      email: adminEmail,
      passwordHash: hash,
      role: "OWNER",
      mfaEnabled: false,
      isActive: true,
    },
  });
  createdAdminId = admin.id;
});

test.afterAll(async () => {
  // Deactivate the temporary E2E admin account & disconnect Prisma cleanly.
  if (createdAdminId) {
    await prisma.adminUser
      .update({ where: { id: createdAdminId }, data: { isActive: false } })
      .catch(() => {});
  }
  await prisma.$disconnect();
});

test("T01, T02, T09: Admin creates draft, uploads 2 photos, publishes, two windows update live via SSE, duplicate blocked, pause/resume/close/export", async ({
  browser,
}) => {
  // 1. Admin signs in & manages full poll lifecycle
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();

  await adminPage.goto("/admin/login", { waitUntil: "networkidle" });
  await adminPage.fill("#admin-email", adminEmail);
  await adminPage.fill("#admin-password", adminPassword);
  await adminPage.getByRole("button", { name: /^Sign in$/i }).click();

  await expect(adminPage).toHaveURL(/\/admin$/);
  await expect(adminPage.getByRole("heading", { name: /Poll Overview/i })).toBeVisible();
  await expect(adminPage.getByText(/Accepted votes/i).first()).toBeVisible();
  await adminPage.screenshot({
    path: path.join(SCREENSHOT_DIR, "admin-overview.png"),
    fullPage: false,
  });

  // Create draft poll
  await adminPage.getByRole("button", { name: /New Poll/i }).click();
  await adminPage.getByPlaceholder("Best design for the club jersey?").fill(`E2E Live Poll ${runId}`);
  await adminPage.getByPlaceholder("club-jersey-design-2026").fill(e2ePollSlug);
  await adminPage.getByRole("button", { name: /Create draft/i }).click();

  await expect(adminPage).toHaveURL(/\/admin\/polls\//);
  const pollUrl = adminPage.url();
  const pollId = pollUrl.split("/").pop() || "";

  // Add 2 candidates with uploaded PNG photos
  await adminPage.getByRole("button", { name: /Candidates/i }).click();

  // Candidate 1
  await adminPage.getByPlaceholder("Candidate name (English)").fill("Periwinkle Labs");
  await adminPage.getByPlaceholder("Short description / bio").fill("First E2E candidate with uploaded PNG");
  const fileInput1 = adminPage.locator('form input[type="file"]').first();
  await fileInput1.setInputFiles(tmpImgA);
  await expect(adminPage.locator('form img[alt="Preview"]')).toBeVisible();
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Periwinkle Labs" })).toBeVisible();

  // Candidate 2
  await adminPage.getByPlaceholder("Candidate name (English)").fill("Mint Studio");
  await adminPage.getByPlaceholder("Short description / bio").fill("Second E2E candidate with uploaded PNG");
  const fileInput2 = adminPage.locator('form input[type="file"]').first();
  await fileInput2.setInputFiles(tmpImgB);
  await expect(adminPage.locator('form img[alt="Preview"]')).toBeVisible();
  await adminPage.getByRole("button", { name: /Add candidate/i }).click();
  await expect(adminPage.getByRole("heading", { name: "Mint Studio" })).toBeVisible();

  await adminPage.screenshot({
    path: path.join(SCREENSHOT_DIR, "admin-editor-candidates.png"),
    fullPage: false,
  });

  // Preview tab check
  await adminPage.getByRole("button", { name: /^Preview$/i }).click();
  await expect(adminPage.locator("iframe[title='Poll preview']")).toBeVisible();

  // Publish live!
  await adminPage.getByRole("button", { name: /Publish Live/i }).click();
  await expect(adminPage.getByText(/Published polls are frozen/i)).toBeVisible();

  // 2. Open TWO separate public voter contexts simultaneously (T09!)
  const voterCtxA = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: {
      "x-voteroom-test-ip": "198.51.100.201",
      "x-voteroom-test-secret": testIpSecret,
    },
  });
  const voterCtxB = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: {
      "x-voteroom-test-ip": "198.51.100.202",
      "x-voteroom-test-secret": testIpSecret,
    },
  });

  const pageA = await voterCtxA.newPage();
  const pageB = await voterCtxB.newPage();

  await pageA.goto(`/p/${e2ePollSlug}`, { waitUntil: "networkidle" });
  await pageB.goto(`/p/${e2ePollSlug}`, { waitUntil: "networkidle" });

  // Zero votes state on both windows
  await expect(pageB.getByText(/No leader yet/i)).toBeVisible();

  // Cast vote in Window A (with Hindi opinion!)
  await pageA.getByRole("radio", { name: /Vote for Periwinkle Labs/i }).click();
  await expect(pageA.getByRole("dialog")).toBeVisible();
  await pageA.fill("#vr-opinion", "शानदार लाइव टेस्ट!");
  await pageA.getByRole("button", { name: /Confirm vote/i }).click();

  await expect(
    pageA.getByRole("heading", { name: /Your vote has been recorded/i })
  ).toBeVisible();
  await pageA.screenshot({
    path: path.join(SCREENSHOT_DIR, "desktop-1440-submitted.png"),
    fullPage: false,
  });
  await pageA.getByRole("button", { name: /^Done$/i }).click();

  // T09: Window B MUST update automatically via SSE without any manual reload!
  await expect(pageB.getByText(/Leading by 1/i)).toBeVisible({ timeout: 5000 });
  await expect(pageB.getByText(/100\.0%/).first()).toBeVisible({ timeout: 5000 });
  await expect(pageB.getByText(/Just now/i).first()).toBeVisible({ timeout: 5000 });
  await pageB.screenshot({
    path: path.join(SCREENSHOT_DIR, "desktop-1440-live-updated.png"),
    fullPage: true,
  });

  // T02: Fresh incognito context with SAME IP as Voter A must be blocked cleanly!
  const dupCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: {
      "x-voteroom-test-ip": "198.51.100.201",
      "x-voteroom-test-secret": testIpSecret,
    },
  });
  const dupPage = await dupCtx.newPage();
  await dupPage.goto(`/p/${e2ePollSlug}`, { waitUntil: "networkidle" });
  await dupPage.getByRole("radio", { name: /Vote for Mint Studio/i }).click();
  await dupPage.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(
    dupPage.getByText(/A vote has already been recorded from this network/i)
  ).toBeVisible();
  await dupCtx.close();

  // Window B votes for Mint Studio -> ties 1-1 -> both 50.0%!
  await pageB.getByRole("radio", { name: /Vote for Mint Studio/i }).click();
  await pageB.getByRole("button", { name: /Confirm vote/i }).click();
  await expect(
    pageB.getByRole("heading", { name: /Your vote has been recorded/i })
  ).toBeVisible();
  await pageB.getByRole("button", { name: /^Done$/i }).click();

  // Window A converges to tie 50.0% / 50.0% automatically via SSE!
  await expect(pageA.getByText(/Tied for the lead/i)).toBeVisible({ timeout: 5000 });
  await voterCtxA.close();
  await voterCtxB.close();

  // 3. Admin pauses, resumes, closes irreversibly, checks CSV export & archives poll
  await adminPage.getByRole("button", { name: /^Pause$/i }).click();
  await expect(adminPage.getByText(/PAUSED/i).first()).toBeVisible();

  await adminPage.getByRole("button", { name: /^Resume$/i }).click();
  await expect(adminPage.getByText(/LIVE/i).first()).toBeVisible();

  await adminPage.getByRole("button", { name: /Close Poll/i }).click();
  await adminPage.getByRole("checkbox").check();
  await adminPage.getByRole("button", { name: /Close Poll Permanently/i }).click();
  await expect(adminPage.getByText(/CLOSED/i).first()).toBeVisible();

  // Verify CSV export matches exact database total (2 ballots, 1-1 tie)
  const csvRes = await adminPage.request.get(`/api/admin/polls/${pollId}/export`);
  expect(csvRes.status()).toBe(200);
  const csvText = await csvRes.text();
  expect(csvText).toContain('"Total Accepted Ballots","2"');
  expect(csvText).toContain("Periwinkle Labs");
  expect(csvText).toContain("Mint Studio");

  // Archive so it stays tidy in admin list
  await adminPage.getByRole("button", { name: /^Archive$/i }).click();
  await expect(adminPage.getByText(/ARCHIVED/i).first()).toBeVisible();

  // Check Audit Log contains recorded lifecycle events
  await adminPage.goto("/admin/audit", { waitUntil: "networkidle" });
  await expect(adminPage.getByText("POLL_CLOSED").first()).toBeVisible();
  await expect(adminPage.getByText("POLL_EXPORT_CSV").first()).toBeVisible();

  await adminCtx.close();
});
