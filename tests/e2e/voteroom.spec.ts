import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = path.resolve(process.cwd(), "test-results/screenshots");

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("VoteRoom public voting, live updates, themes, Hindi & responsive QA", () => {
  test("T15: desktop 1440x900 dark & light, Hindi toggle, share modal + QR, and closed tie poll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // First screen shows actual question & candidates (no marketing hero)
    await expect(
      page.getByRole("heading", { name: /Campus Fest 2026/i })
    ).toBeVisible();
    await expect(page.getByRole("radio", { name: /Midnight Sitar/i })).toBeVisible();
    await expect(page.getByText(/7 votes/i).first()).toBeVisible();

    // No horizontal scroll on desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(desktopOverflow).toBe(false);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-1440-dark-ballot.png"),
      fullPage: true,
    });

    // Switch to light mode & capture (verify clean instant swap)
    await page.getByRole("button", { name: /Light mode/i }).click();
    await expect(page.locator("html")).toHaveClass(/light/);
    await page.waitForTimeout(120);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-1440-light-ballot.png"),
      fullPage: false,
    });

    // Switch back to dark, then switch to Hindi & verify translated content
    await page.getByRole("button", { name: /Dark mode/i }).click();
    await page.getByRole("button", { name: /Switch language to Hindi/i }).click();
    await expect(page.getByText(/कैंपस फेस्ट 2026/)).toBeVisible();
    await expect(page.getByText(/मिडनाइट सितार/).first()).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-1440-hindi.png"),
      fullPage: false,
    });

    // Switch back to English and open Share QR modal
    await page.getByRole("button", { name: /Switch language to English/i }).click();
    await page.getByRole("button", { name: /Share/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByAltText(/Scan to open/i)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).not.toBeVisible();

    // Closed tie poll renders joint winners cleanly
    await page.goto("/p/neighborhood-movie-night-2026", { waitUntil: "networkidle" });
    await expect(page.getByText(/Joint winners/i).first()).toBeVisible();
    await expect(page.getByText(/40\.0%/).first()).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "desktop-1440-closed-tie.png"),
      fullPage: true,
    });
  });

  test("T15: mobile 390x844 & 320px Hindi & tablet 768x1024 have zero horizontal overflow", async ({
    page,
  }) => {
    // Tablet check
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/", { waitUntil: "networkidle" });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(tabletOverflow).toBe(false);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "tablet-768-ballot.png"),
      fullPage: true,
    });

    // Mobile 390x844 ballot + confirmation sheet (cancel, do NOT submit yet)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "mobile-390-ballot.png"),
      fullPage: true,
    });

    // Open mobile bottom confirmation sheet
    await page.getByRole("radio", { name: /Vote for Neon Tabla/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText(/Your vote is final/i)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "mobile-390-confirm-sheet.png"),
      fullPage: false,
    });
    await page.getByRole("button", { name: /Cancel/i }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();

    // Narrow 320px Hindi check
    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole("button", { name: /Switch language to Hindi/i }).click();
    await expect(page.getByText(/कैंपस फेस्ट 2026/)).toBeVisible();
    const narrowOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(narrowOverflow).toBe(false);
  });

  test("Admin login page renders cleanly without default credentials", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/login", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Admin sign in/i })).toBeVisible();
    await expect(page.locator("#admin-email")).toHaveValue("");
    await expect(page.locator("#admin-password")).toHaveValue("");
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "admin-login.png"),
      fullPage: false,
    });

    // Unauthorized access to /admin redirects to /admin/login
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
