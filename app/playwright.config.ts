import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // A production build hydrates deterministically; `next dev` can serve the
    // shell before the client bundle is ready, which makes click tests flaky.
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_STELLAR_NETWORK: "testnet",
      NEXT_PUBLIC_NETWORK_PASSPHRASE:
        "Test SDF Network ; September 2015",
      NEXT_PUBLIC_RPC_URL: "https://soroban-testnet.stellar.org",
      NEXT_PUBLIC_SOULBOUND_CONTRACT: "",
      NEXT_PUBLIC_CREDENTIAL_CONTRACT: "",
      NEXT_PUBLIC_REPUTATION_CONTRACT: "",
      NEXT_PUBLIC_AGGREGATOR_CONTRACT: "",
    },
  },
});
