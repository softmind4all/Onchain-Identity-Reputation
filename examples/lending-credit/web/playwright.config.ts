import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;

// Public Deployment 4 contract IDs (single-admin validation deployment).
const DEPLOYMENT4 = {
  soulbound: "CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S",
  credential: "CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI",
  reputation: "CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL",
  aggregator: "CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC",
  source: "GA6IVKFZXRQ4AH4GSE6J5ERC66BAXHH4T7MQO65EP43ULBGMFFQCKXYX",
};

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
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_STELLAR_NETWORK: "testnet",
      NEXT_PUBLIC_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
      NEXT_PUBLIC_RPC_URL: "https://soroban-testnet.stellar.org",
      NEXT_PUBLIC_SOULBOUND_CONTRACT:
        process.env.NEXT_PUBLIC_SOULBOUND_CONTRACT ?? DEPLOYMENT4.soulbound,
      NEXT_PUBLIC_CREDENTIAL_CONTRACT:
        process.env.NEXT_PUBLIC_CREDENTIAL_CONTRACT ?? DEPLOYMENT4.credential,
      NEXT_PUBLIC_REPUTATION_CONTRACT:
        process.env.NEXT_PUBLIC_REPUTATION_CONTRACT ?? DEPLOYMENT4.reputation,
      NEXT_PUBLIC_AGGREGATOR_CONTRACT:
        process.env.NEXT_PUBLIC_AGGREGATOR_CONTRACT ?? DEPLOYMENT4.aggregator,
      NEXT_PUBLIC_SIMULATION_SOURCE_ACCOUNT:
        process.env.NEXT_PUBLIC_SIMULATION_SOURCE_ACCOUNT ?? DEPLOYMENT4.source,
    },
  },
});
