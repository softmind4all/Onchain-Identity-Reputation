#!/usr/bin/env node
/**
 * Wait until a pending soulbound-token recovery is executable, then complete
 * it with the admin signer and record the resulting evidence.
 *
 * Env: ADMIN_SECRET, OLD_OWNER, optional SOULBOUND_CONTRACT / CONTRACT_*,
 * EVIDENCE_OUT (default /tmp/oir-deploy4-out/recovery-evidence.json).
 */
import { Keypair } from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { SoulboundTokenClient, getTransactionStatus } from "../dist/index.js";

const env = process.env;
if (!env.ADMIN_SECRET || !env.OLD_OWNER) {
  console.error("ADMIN_SECRET and OLD_OWNER are required");
  process.exit(2);
}
const admin = Keypair.fromSecret(env.ADMIN_SECRET);
const rpcUrl = env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
const config = {
  rpcUrl,
  networkPassphrase:
    env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  sourceAccount: admin.publicKey(),
  contracts: {
    soulboundToken:
      env.SOULBOUND_CONTRACT ??
      "CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S",
    credentialRegistry:
      env.CREDENTIAL_CONTRACT ??
      "CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI",
    reputationScore:
      env.REPUTATION_CONTRACT ??
      "CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL",
    identityAggregator:
      env.AGGREGATOR_CONTRACT ??
      "CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC",
  },
};
const client = new SoulboundTokenClient(config);
const output =
  env.EVIDENCE_OUT ?? "/tmp/oir-deploy4-out/recovery-evidence.json";
const oldOwner = env.OLD_OWNER;

function log(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

const initial = await client.recovery(oldOwner);
if (!initial) {
  console.error("no pending recovery for old owner");
  process.exit(1);
}
log(
  `pending recovery newOwner=${initial.newOwner} requestedAt=${initial.requestedAt} executableAt=${initial.executableAt}`
);

let result = null;
let lastError = null;
while (!result) {
  const now = Math.floor(Date.now() / 1000);
  if (now + 2 < Number(initial.executableAt)) {
    const waitMs = Math.min(
      30_000,
      Math.max(1_000, (Number(initial.executableAt) - now - 1) * 1_000)
    );
    log(`waiting ${Math.round(waitMs / 1000)}s until executable`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    continue;
  }
  try {
    result = await client.completeRecovery(admin, oldOwner);
    log(`complete_recovery tx ${result.hash}`);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    log(`attempt rejected, retrying in 20s: ${lastError.slice(0, 140)}`);
    await new Promise((resolve) => setTimeout(resolve, 20_000));
  }
}

const status = await getTransactionStatus(config, result.hash);
const oldToken = await client.get(oldOwner);
const newToken = await client.get(initial.newOwner);
const pending = await client.recovery(oldOwner);
const evidence = {
  generatedAt: new Date().toISOString(),
  contract: config.contracts.soulboundToken,
  oldOwner,
  newOwner: initial.newOwner,
  request: {
    requestedAt: initial.requestedAt.toString(),
    executableAt: initial.executableAt.toString(),
  },
  transaction: result.hash,
  status,
  after: {
    oldOwnerHasToken: await client.has(oldOwner),
    newOwnerHasToken: await client.has(initial.newOwner),
    oldToken,
    newToken,
    pendingRecovery: pending,
  },
  lastErrorBeforeSuccess: lastError,
};
writeFileSync(output, JSON.stringify(evidence, (_key, value) =>
  typeof value === "bigint" ? value.toString() : value, 2));
log(`saved ${output}`);
