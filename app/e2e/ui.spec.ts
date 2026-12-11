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
