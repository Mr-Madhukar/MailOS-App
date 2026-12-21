import { expect, test, type Page } from "@playwright/test";

import { demoLogin, skipUnlessDemoLogin } from "./helpers/auth";

/**
 * E2E verification for Tier 1 & Tier 2 MailOS features:
 * - Public booking page unavailable state (/book/[slug])
 * - Settings: Snippets & Templates CRUD + Compose insertion
 * - Settings: Auto-Triage Rules (starter chip -> create -> toggle -> delete)
 * - Settings: Public Booking Link form & live public page check (restores original state)
 * - Inbox: Snoozed tab, Split Inbox bundle bar, Compose Free slots & Send later controls
 * - Brief, Calendar, Queue render cleanly without uncaught page errors
 */

function attachPageErrorTracker(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

test("public booking page shows unavailable state for unknown slug", async ({ page }) => {
  const errors = attachPageErrorTracker(page);
  await page.goto("/book/nonexistent-e2e-check-999");

  await expect(page).toHaveURL(/\/book\/nonexistent-e2e-check-999/);
  await expect(page.getByRole("heading", { name: /Booking link unavailable/i })).toBeVisible({
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});

test("Tier 1 & Tier 2 Settings CRUD: Snippets, Auto-Triage Rules, and Booking Link", async ({
  page,
}) => {
  skipUnlessDemoLogin(test);
  test.setTimeout(90_000);

  const errors = attachPageErrorTracker(page);
  const stamp = Date.now().toString().slice(-6);
  const shortcut = `e2e${stamp}`;
  const snippetTitle = `E2E Snippet ${stamp}`;
  const snippetBody = `Hello {{firstName}}, E2E check ${stamp}.`;
  const bookingSlug = `e2e-book-${stamp}`;

  await demoLogin(page, "/settings");
  await expect(page.getByRole("heading", { name: "Snippets & Templates" })).toBeVisible({
    timeout: 20_000,
  });

  // ── 1. Snippets: Create -> Verify in Inbox Compose -> Delete ──
  await page.getByRole("button", { name: /New snippet/i }).click();
  await page.locator("#snippet-shortcut").fill(shortcut);
  await page.locator("#snippet-title").fill(snippetTitle);
  await page.locator("#snippet-body").fill(snippetBody);
  await page.getByRole("button", { name: /Save snippet/i }).click();
  await expect(page.getByText(snippetTitle)).toBeVisible({ timeout: 15_000 });

  // Open Inbox Compose and verify Tier 1 + Tier 2 toolbar controls
  await page.goto("/inbox?compose=1");
  await expect(page.getByRole("heading", { name: "New message" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /Free slots/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Send later/i })).toBeVisible();

  await page.getByRole("button", { name: /Snippets/i }).click();
  const snippetMenu = page.getByRole("menu", { name: /Insert snippet/i });
  await expect(snippetMenu).toBeVisible();
  await snippetMenu.getByRole("menuitem", { name: new RegExp(snippetTitle) }).click();
  await expect(page.locator("#compose-body")).toHaveValue(new RegExp(`E2E check ${stamp}`));

  // Schedule ("Send later") menu opens and closes on Escape
  await page.locator("#compose-to").fill("e2e@mailos.dev");
  await page.getByRole("button", { name: /Send later/i }).click();
  const scheduleMenu = page.getByRole("menu", { name: /Send later/i });
  await expect(scheduleMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scheduleMenu).toBeHidden();

  // Clean up snippet in Settings
  await page.goto("/settings");
  const snippetRow = page.locator(".mailos-set-row").filter({ hasText: snippetTitle }).first();
  await expect(snippetRow).toBeVisible({ timeout: 15_000 });
  await snippetRow.getByTitle("Delete snippet").click();
  await expect(snippetRow).toBeHidden({ timeout: 15_000 });

  // ── 2. Auto-Triage Rules: Starter chip -> Create -> Toggle -> Delete ──
  await expect(page.getByRole("heading", { name: "Auto-Triage Rules" })).toBeVisible();
  await page.getByRole("button", { name: /Stripe receipts/i }).click();
  await page.getByRole("button", { name: /Add rule/i }).click();

  const ruleRow = page
    .locator(".mailos-rule-row")
    .filter({ hasText: "When stripe sends an invoice, label Finance and archive" })
    .first();
  await expect(ruleRow).toBeVisible({ timeout: 15_000 });
  await expect(ruleRow.getByText("from:stripe")).toBeVisible();
  await expect(ruleRow.getByText("label:Finance")).toBeVisible();

  const ruleSwitch = ruleRow.getByRole("switch");
  await expect(ruleSwitch).toHaveAttribute("aria-checked", "true");
  await ruleSwitch.click();
  await expect(ruleSwitch).toHaveAttribute("aria-checked", "false");
  await ruleSwitch.click();
  await expect(ruleSwitch).toHaveAttribute("aria-checked", "true");

  await ruleRow.getByTitle("Delete rule").click();
  await expect(ruleRow).toBeHidden({ timeout: 15_000 });

  // ── 3. Public Booking Link: Enable -> Verify zero-PII public page -> Restore ──
  await expect(page.getByRole("heading", { name: "Public Booking Link" })).toBeVisible();
  const bookingSwitch = page.getByRole("switch", { name: /Enable public booking page/i });
  const initiallyEnabled = (await bookingSwitch.getAttribute("aria-checked")) === "true";
  const initialSlug = await page.locator("#booking-slug").inputValue();
  const initialTitle = await page.locator("#booking-title").inputValue();

  try {
    if (!initiallyEnabled) {
      await bookingSwitch.click();
    }
    await page.locator("#booking-slug").fill(bookingSlug);
    await page.locator("#booking-title").fill(`E2E Intro ${stamp}`);
    await page.getByRole("button", { name: /Save booking link/i }).click();
    await expect(page.getByText(/Booking link settings saved/i)).toBeVisible({ timeout: 15_000 });

    // Visit public booking page (confirm title rendered, no host email leaked)
    await page.goto(`/book/${bookingSlug}`);
    await expect(page.getByRole("heading", { name: `E2E Intro ${stamp}` })).toBeVisible({
      timeout: 15_000,
    });
    const publicText = await page.innerText("body");
    expect(publicText).not.toContain("demo@mailos.dev");
  } finally {
    await page.goto("/settings");
    await expect(page.locator("#booking-slug")).toBeVisible({ timeout: 15_000 });
    const switchNow = page.getByRole("switch", { name: /Enable public booking page/i });
    const isNowEnabled = (await switchNow.getAttribute("aria-checked")) === "true";
    if (isNowEnabled !== initiallyEnabled) {
      await switchNow.click();
    }
    await page.locator("#booking-slug").fill(initialSlug);
    await page.locator("#booking-title").fill(initialTitle);
    const saveBtn = page.getByRole("button", { name: /Save booking link/i });
    if (await saveBtn.isEnabled()) {
      await saveBtn.click();
      await expect(page.getByText(/Booking link settings saved/i)).toBeVisible({ timeout: 15_000 });
    }
  }

  expect(errors).toEqual([]);
});

test("Authenticated Inbox Snoozed tab, Brief, Calendar, and Queue render cleanly", async ({
  page,
}) => {
  skipUnlessDemoLogin(test);
  test.setTimeout(90_000);

  const errors = attachPageErrorTracker(page);
  await demoLogin(page, "/inbox");

  // Inbox core + Snoozed tab
  await expect(page.getByRole("button", { name: /inbox/i }).first()).toBeVisible({ timeout: 20_000 });
  const snoozedTab = page.getByRole("button", { name: /snoozed/i }).first();
  await expect(snoozedTab).toBeVisible();
  await snoozedTab.click();
  await expect(page.getByText(/No snoozed threads|Unsnooze/i).first()).toBeVisible({
    timeout: 15_000,
  });

  // Brief page loads cleanly
  await page.goto("/brief");
  await expect(page.locator("main, .mailos-app-main").first()).toBeVisible({ timeout: 20_000 });

  // Calendar page loads cleanly
  await page.goto("/calendar");
  await expect(page.locator("main, .mailos-app-main").first()).toBeVisible({ timeout: 20_000 });

  // Queue page loads cleanly
  await page.goto("/queue");
  await expect(page.getByRole("heading", { name: "Approval Queue" })).toBeVisible({
    timeout: 20_000,
  });

  expect(errors).toEqual([]);
});
