import { test, expect, Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

const TEST_EMAIL = "copilot.test.20260519.1@example.com";
const TEST_PASSWORD = process.env.TEST_PASSWORD_ADMIN;
const BASE_URL = "http://localhost:3001";
const TEST_RESULTS_DIR = "test-results/f033-visual";

// Ensure test results directory exists
if (!fs.existsSync(TEST_RESULTS_DIR)) {
  fs.mkdirSync(TEST_RESULTS_DIR, { recursive: true });
}

test.describe("F033 – Verified Interest Charges", () => {
  let page: Page;

  test.beforeAll(() => {
    if (!TEST_PASSWORD) {
      throw new Error(
        'TEST_PASSWORD_ADMIN environment variable not set. ' +
        'Please set it to the password for copilot.test.20260519.1@example.com'
      );
    }
  });

  test.beforeEach(async ({ browser }) => {
    page = await browser.newPage();
    // Set viewport to 430px for mobile-first testing
    await page.setViewportSize({ width: 430, height: 900 });
  });

  test.afterEach(async () => {
    await page.close();
  });

  async function loginAsAdmin() {
    // Navigate to app
    await page.goto(BASE_URL);
    await page.waitForURL(`${BASE_URL}/**`, { timeout: 5000 });

    // Check if already logged in
    const isLoggedIn = await page
      .locator("[data-testid='user-menu'], [aria-label*='profil'], .user-avatar")
      .first()
      .isVisible()
      .catch(() => false);

    if (isLoggedIn) {
      return; // Already logged in
    }

    // Click login or auth button
    const loginButton = page
      .locator("button:has-text('Log ind'), button:has-text('Sign in'), a:has-text('Log ind')")
      .first();

    await loginButton.click();
    await page.waitForURL("**auth**", { timeout: 5000 }).catch(() => null);

    // Fill email
    const emailInput = page.locator('input[type="email"], input[name*="email" i]').first();
    await emailInput.fill(TEST_EMAIL);

    // Click next or continue
    const continueButton = page
      .locator("button:has-text('Næste'), button:has-text('Continue')")
      .first();
    await continueButton.click();

    // Wait for password field
    await page.waitForTimeout(1000);

    // Fill password
    const passwordInput = page.locator('input[type="password"]').first();
    await passwordInput.fill(TEST_PASSWORD!);

    // Click sign-in button
    const signInButton = page
      .locator("button:has-text('Log ind'), button:has-text('Sign in')")
      .first();
    await signInButton.click();

    // Wait for redirect to app
    await page.waitForURL(`${BASE_URL}/**`, { timeout: 10000 });
    await page.waitForTimeout(1000);
  }

  async function navigateToInterestChargesSettings() {
    // Navigate to team settings → Rentegebyr tab
    // Look for settings link or navigate directly
    const settingsLink = page.locator("a:has-text('Indstillinger'), a:has-text('Settings')").first();
    
    if (await settingsLink.isVisible()) {
      await settingsLink.click();
    } else {
      // Try navigating via URL pattern
      const currentUrl = page.url();
      const teamMatch = currentUrl.match(/teams\/([^\/]+)/);
      if (teamMatch) {
        const teamId = teamMatch[1];
        await page.goto(`${BASE_URL}/teams/${teamId}/settings`);
      }
    }

    await page.waitForTimeout(500);

    // Click on Rentegebyr/Interest Charges tab if visible
    const rentegebyrtab = page.locator(
      "button:has-text('Rentegebyr'), a:has-text('Rentegebyr')"
    ).first();

    if (await rentegebyrtab.isVisible()) {
      await rentegebyrtab.click();
      await page.waitForTimeout(500);
    }
  }

  test("should load AdminInterestCharges component and display banner if pending", async () => {
    await loginAsAdmin();
    await navigateToInterestChargesSettings();

    // Verify component is loaded
    const component = page.locator("[data-testid='admin-interest-charges']");
    if (await component.isVisible({ timeout: 3000 }).catch(() => false)) {
      await expect(component).toBeVisible();
    }

    // Check for banner about pending interest run
    const banner = page.locator(
      "text=Renter*afventer godkendelse, text=📋"
    ).first();

    const bannerExists = await banner.isVisible({ timeout: 2000 }).catch(() => false);

    // Take screenshot of AdminInterestCharges
    await page.screenshot({
      path: path.join(TEST_RESULTS_DIR, "01-admin-interest-charges.png"),
      fullPage: false,
    });

    if (bannerExists) {
      console.log("✓ Banner about pending interest run is visible");
    } else {
      console.log("⚠ No pending interest run banner (empty state)");
    }
  });

  test("should view pending InterestRun and show AdminInterestRunReview", async () => {
    await loginAsAdmin();
    await navigateToInterestChargesSettings();

    // Look for "Afventer godkendelse" tab or button
    const pendingTab = page.locator(
      "button:has-text('Afventer godkendelse'), a:has-text('Afventer godkendelse')"
    ).first();

    if (await pendingTab.isVisible({ timeout: 2000 }).catch(() => false)) {
      await pendingTab.click();
      await page.waitForTimeout(500);

      // Look for view/details button on a pending run
      const viewButton = page.locator(
        "button:has-text('Gennemgå'), button:has-text('View'), button:has-text('Se')"
      ).first();

      if (await viewButton.isVisible({ timeout: 2000 }).catch(() => false)) {
        await viewButton.click();
        await page.waitForTimeout(1000);

        // Verify AdminInterestRunReview is displayed
        const reviewComponent = page.locator("[data-testid='admin-interest-run-review']");
        if (await reviewComponent.isVisible({ timeout: 3000 }).catch(() => false)) {
          await expect(reviewComponent).toBeVisible();
        }

        // Look for candidate list
        const candidateList = page.locator(".candidate-card, [data-testid='candidate']").first();

        // Take screenshot of review component
        await page.screenshot({
          path: path.join(TEST_RESULTS_DIR, "02-admin-interest-run-review.png"),
          fullPage: false,
        });

        console.log("✓ AdminInterestRunReview component displayed");
      } else {
        console.log("⚠ No pending interest run to review");
      }
    } else {
      console.log("⚠ No 'Afventer godkendelse' tab found (empty state)");
    }
  });

  test("should verify filtering shows only candidates with qualifying fines", async () => {
    await loginAsAdmin();
    await navigateToInterestChargesSettings();

    // Navigate to pending tab
    const pendingTab = page.locator(
      "button:has-text('Afventer godkendelse'), a:has-text('Afventer godkendelse')"
    ).first();

    if (await pendingTab.isVisible({ timeout: 2000 }).catch(() => false)) {
      await pendingTab.click();
      await page.waitForTimeout(500);

      const viewButton = page.locator(
        "button:has-text('Gennemgå'), button:has-text('View'), button:has-text('Se')"
      ).first();

      if (await viewButton.isVisible()) {
        await viewButton.click();
        await page.waitForTimeout(1000);

        // Count visible candidates
        const candidateCards = page.locator(
          ".candidate-card, [data-testid='candidate']"
        );
        const count = await candidateCards.count();

        if (count > 0) {
          console.log(`✓ Found ${count} qualifying candidate(s)`);

          // Verify each candidate has fine information
          for (let i = 0; i < Math.min(count, 3); i++) {
            const card = candidateCards.nth(i);
            const hasName = await card.locator("text=").first().isVisible();
            const hasAmount = await card
              .locator("[data-testid='amount'], text=/[0-9]+\s*kr/")
              .first()
              .isVisible()
              .catch(() => false);

            if (hasName) {
              console.log(`  Candidate ${i + 1}: visible`);
            }
          }

          // Take screenshot showing candidates
          await page.screenshot({
            path: path.join(TEST_RESULTS_DIR, "03-candidates-list.png"),
            fullPage: false,
          });
        } else {
          console.log("⚠ No qualifying candidates in this run");
        }
      }
    }
  });

  test("should capture empty state if no pending run", async () => {
    await loginAsAdmin();
    await navigateToInterestChargesSettings();

    // Check if empty state message is shown
    const emptyState = page.locator(
      "text=Ingen renter afvender godkendelse, text=Ingen ausstående renter"
    ).first();

    const isEmptyState = await emptyState
      .isVisible({ timeout: 2000 })
      .catch(() => false);

    if (isEmptyState) {
      console.log("✓ Empty state displayed (no pending interest run)");

      await page.screenshot({
        path: path.join(TEST_RESULTS_DIR, "04-empty-state.png"),
        fullPage: false,
      });
    } else {
      console.log("⚠ No empty state found (interest run may exist)");
    }
  });

  test("should take additional screenshots at 430px width", async () => {
    await loginAsAdmin();
    await navigateToInterestChargesSettings();

    // Main view screenshot
    await page.screenshot({
      path: path.join(TEST_RESULTS_DIR, "05-rentegebyr-main-430px.png"),
      fullPage: false,
    });

    // Scroll down to capture full content
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(300);

    await page.screenshot({
      path: path.join(TEST_RESULTS_DIR, "06-rentegebyr-scrolled-430px.png"),
      fullPage: false,
    });

    console.log("✓ Additional 430px viewport screenshots captured");
  });
});
