import { expect, test, type Page } from "@playwright/test";

import { demoLogin, skipUnlessDemoLogin } from "./helpers/auth";

function trackPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

test("Phase 1 AI: Analytics shows routing chain + Finance Ledger, Compose shows live Pre-Send Guardrail", async ({
  page,
}) => {
  skipUnlessDemoLogin(test);
  test.setTimeout(90_000);
  const errors = trackPageErrors(page);

  await demoLogin(page, "/analytics");
  await expect(page.getByRole("heading", { name: /AI Usage & Provider Routing/i })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/Routing chain:/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: /Finance Ledger/i })).toBeVisible();

  await page.getByRole("button", { name: "30d" }).click();
  await expect(page.getByRole("button", { name: "30d" })).toHaveAttribute("data-active", "true");

  // Compose Pre-Send Guardrail (instant zero-latency browser check)
  await page.goto("/inbox?compose=1");
  await expect(page.getByRole("heading", { name: "New message" })).toBeVisible({ timeout: 20_000 });
  await page
    .locator("#compose-body")
    .fill("Please find attached our config with key sk-1234567890abcdefghijklmnop");

  await expect(page.getByText(/Possible missing attachment/i)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Possible OpenAI\/API key/i)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: /Tone check/i })).toBeVisible();

  expect(errors).toEqual([]);
});

test("Phase 2 & 3 AI: Ask my Inbox RAG, Commitments, Playbooks CRUD, and LangGraph toggle", async ({
  page,
}) => {
  skipUnlessDemoLogin(test);
  test.setTimeout(120_000);
  const errors = trackPageErrors(page);
  const stamp = Date.now().toString().slice(-6);
  const playbookName = `E2E Playbook ${stamp}`;

  // Phase 2: Ask my Inbox Hybrid RAG panel
  await demoLogin(page, "/inbox");
  await expect(page.getByRole("button", { name: /Ask my Inbox/i })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: /Ask my Inbox/i }).click();
  const ragSection = page.getByRole("region", { name: /Ask my Inbox semantic search/i });
  await expect(ragSection).toBeVisible();
  await ragSection.getByRole("button", { name: /Index/i }).click();
  await expect(page.getByText(/Indexed \d+ new chunk/i)).toBeVisible({ timeout: 45_000 });

  await ragSection
    .getByLabel(/Ask a question across your email archive/i)
    .fill("Which email mentions term sheet or valuation?");
  await ragSection.getByRole("button", { name: /^Ask$/i }).click();
  await expect(ragSection.getByText(/pgvector \+ FTS|FTS only/i)).toBeVisible({ timeout: 45_000 });

  // Phase 2: Commitments panel on Brief
  await page.goto("/brief");
  await expect(page.getByRole("heading", { name: /Commitments & Deadlines/i })).toBeVisible({
    timeout: 20_000,
  });

  // Phase 3: Multi-Day Playbooks CRUD in Settings
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: /Multi-Day Playbooks/i })).toBeVisible({
    timeout: 20_000,
  });
  await page.locator("#playbook-name").fill(playbookName);
  await page.locator("#playbook-days").fill("4");
  await page.getByRole("button", { name: /Add playbook/i }).click();

  const pbRow = page.locator(".mailos-rule-row").filter({ hasText: playbookName }).first();
  await expect(pbRow).toBeVisible({ timeout: 15_000 });
  await expect(pbRow.getByText("no-reply:4d")).toBeVisible();

  const pbSwitch = pbRow.getByRole("switch");
  await pbSwitch.click();
  await expect(pbSwitch).toHaveAttribute("aria-checked", "false");
  await pbRow.getByRole("button", { name: new RegExp(`Delete playbook ${playbookName}`) }).click();
  await expect(pbRow).toBeHidden({ timeout: 15_000 });

  // Phase 3: LangGraph toggle chip on Agent page
  await page.goto("/agent");
  const lgToggle = page.getByRole("button", { name: /LangGraph off/i });
  await expect(lgToggle).toBeVisible({ timeout: 20_000 });
  await lgToggle.click();
  await expect(page.getByRole("button", { name: /LangGraph on/i })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  expect(errors).toEqual([]);
});
