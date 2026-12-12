import { expect, test } from "@playwright/test";

/**
 * Browser smoke coverage. This does not drive a real Freighter extension
 * (that requires a browser profile with the extension installed); it verifies
 * the page renders, the CSP nonce is emitted, and the no-wallet path fails
 * safely instead of leaving a dead button.
 */
test("dashboard renders with a CSP nonce and a safe no-wallet path", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  await expect(
    page.getByRole("heading", { name: "Stellar Onchain Identity" })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wallet" })).toBeVisible();

  const csp = response?.headers()["content-security-policy"];
  expect(csp).toBeTruthy();
  expect(csp).toContain("nonce-");
  expect(csp).toContain("default-src 'self'");

  await page.getByRole("button", { name: "Connect Freighter" }).click();

  // Without the extension the UI must surface an error, not hang silently.
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 8_000 });
});

test("public verification page validates input before any network call", async ({
  page,
}) => {
  const response = await page.goto("/verify");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Verify a Stellar wallet" })
  ).toBeVisible();

  await page.getByPlaceholder("G...").fill("not-an-address");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert").first()).toContainText(
    "Stellar public key"
  );
});

test("public profile rejects a malformed address", async ({ page }) => {
  await page.goto("/profile/not-valid");
  await expect(page.getByRole("alert").first()).toContainText(
    "valid Stellar address"
  );
  await expect(page.getByRole("link", { name: "Verify a wallet instead" })).toBeVisible();
});

test("navigation reaches the verification page from the home page", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Verify a wallet" }).click();
  await expect(page).toHaveURL(/\/verify$/);
});
