#!/usr/bin/env node
/**
 * Rehearse the SDK dual-authorization recovery flow against Deployment 4 and
 * leave on-chain state unchanged by cancelling each pending request.
 *
 * 1. All-in-one `beginRecovery(admin, oldOwner, newOwner, newOwnerSigner)`.
 * 2. Browser handoff: `prepareBeginRecovery`, `signBeginRecoveryAuth` and
 *    `submitBeginRecovery`.
 *
 * Env: ADMIN_SECRET, CURRENT_OWNER_SECRET (token holder / old owner),
 * DESTINATION_SECRET (new owner candidate), optional contract IDs and
 * EVIDENCE_OUT. Secrets are read only from the environment and never written.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  SoulboundTokenClient,
  getTransactionStatus,
} from "../dist/index.js";

const env = process.env;
for (const name of [
  "ADMIN_SECRET",
  "CURRENT_OWNER_SECRET",
  "DESTINATION_SECRET",
]) {
  if (!env[name]) {
    console.error(`missing env ${name}`);
    process.exit(2);
  }
}

const admin = Keypair.fromSecret(env.ADMIN_SECRET);
const currentOwner = Keypair.fromSecret(env.CURRENT_OWNER_SECRET);
const destination = Keypair.fromSecret(env.DESTINATION_SECRET);

const rpcUrl = env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
const networkPassphrase =
  env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015";
const config = {
  rpcUrl,
  networkPassphrase,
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

const output =
  env.EVIDENCE_OUT ??
  "/tmp/oir-deploy4-out/sdk-dual-auth-recovery-evidence.json";
mkdirSync(dirname(output), { recursive: true });

const client = new SoulboundTokenClient(config);
const oldOwner = currentOwner.publicKey();
const newOwner = destination.publicKey();

function log(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

const evidence = {
  generatedAt: new Date().toISOString(),
  network: "testnet",
  rpcUrl,
  contract: config.contracts.soulboundToken,
  accounts: {
    admin: admin.publicKey(),
    oldOwner,
    newOwner,
  },
  precondition: {},
  localRejection: null,
  allInOne: {},
  handoff: {},
  finalState: {},
  statusChecks: [],
};

function sanitize(value) {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = sanitize(item);
    return out;
  }
  return value;
}

function save() {
  writeFileSync(output, JSON.stringify(sanitize(evidence), null, 2));
}

async function readState() {
  return {
    recoveryDelay: (await client.recoveryDelay()).toString(),
    oldOwnerHasToken: await client.has(oldOwner),
    newOwnerHasToken: await client.has(newOwner),
    pendingRecovery: await client.recovery(oldOwner),
  };
}

async function statusOf(label, hash) {
  const status = await getTransactionStatus(config, hash);
  const entry = { label, ...status };
  evidence.statusChecks.push(entry);
  save();
  return entry;
}

async function assertCleanState() {
  const state = await readState();
  if (!state.oldOwnerHasToken) {
    throw new Error(`old owner ${oldOwner} does not hold a token`);
  }
  if (state.newOwnerHasToken) {
    throw new Error(`destination ${newOwner} already holds a token`);
  }
  if (state.pendingRecovery !== null) {
    throw new Error(`old owner ${oldOwner} already has a pending recovery`);
  }
  return state;
}

async function cancelPending(label) {
  const pending = await client.recovery(oldOwner);
  if (!pending) return null;
  log(`${label}: cancelling pending recovery as old owner`);
  const result = await client.cancelRecovery(currentOwner, oldOwner, oldOwner);
  log(`${label}: cancel_recovery tx ${result.hash}`);
  await statusOf(`${label}-cancel`, result.hash);
  return result;
}

const initial = await readState();
evidence.initialState = initial;
if (initial.pendingRecovery !== null) {
  if (!initial.oldOwnerHasToken || initial.newOwnerHasToken) {
    throw new Error("unexpected token state while cleaning a pending recovery");
  }
  if (initial.pendingRecovery.newOwner !== newOwner) {
    throw new Error(
      `pending recovery belongs to ${initial.pendingRecovery.newOwner}, not ${newOwner}`
    );
  }
  log("preflight: cancelling a pending recovery left by an earlier run");
  const cleanup = await client.cancelRecovery(currentOwner, oldOwner, oldOwner);
  log(`preflight: cancel_recovery tx ${cleanup.hash}`);
  await statusOf("preflight-cleanup-cancel", cleanup.hash);
  evidence.preflightCleanup = {
    pendingRecovery: initial.pendingRecovery,
    cancelHash: cleanup.hash,
    ledger: cleanup.ledger,
  };
  save();
}

const before = await assertCleanState();
evidence.precondition = before;
log(
  `precondition ok: oldOwner=${oldOwner} hasToken=true newOwner=${newOwner} noToken=true delay=${before.recoveryDelay}`
);

try {
  await client.beginRecovery(admin, oldOwner, newOwner);
  throw new Error("local guard unexpectedly allowed beginRecovery without newOwnerSigner");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (!message.includes("beginRecovery requires newOwnerSigner")) {
    throw error;
  }
  evidence.localRejection = { expected: true, message };
  log(`local guard rejected single-signer beginRecovery: ${message}`);
}
save();

// 1. All-in-one SDK call with both signers.
log("all-in-one: beginRecovery with admin and new-owner signers");
const allInOneResult = await client.beginRecovery(
  admin,
  oldOwner,
  newOwner,
  destination
);
log(`all-in-one: begin_recovery tx ${allInOneResult.hash}`);
evidence.allInOne.begin = {
  hash: allInOneResult.hash,
  ledger: allInOneResult.ledger,
  status: await statusOf("all-in-one-begin", allInOneResult.hash),
};
const allInOnePending = await client.recovery(oldOwner);
if (
  !allInOnePending ||
  allInOnePending.newOwner !== newOwner
) {
  throw new Error("all-in-one begin did not store the expected recovery");
}
evidence.allInOne.pending = allInOnePending;
save();
log(
  `all-in-one: pending recovery newOwner=${allInOnePending.newOwner} executableAt=${allInOnePending.executableAt}`
);

const allInOneCancel = await cancelPending("all-in-one");
evidence.allInOne.cancel = allInOneCancel
  ? { hash: allInOneCancel.hash, ledger: allInOneCancel.ledger }
  : null;
const afterAllInOne = await readState();
if (
  afterAllInOne.pendingRecovery !== null ||
  !afterAllInOne.oldOwnerHasToken ||
  afterAllInOne.newOwnerHasToken
) {
  throw new Error("all-in-one cancel did not restore the original state");
}
save();

// 2. Browser-style handoff: prepare (admin), sign auth entry (new owner),
// submit (admin).
log("handoff: prepare begin_recovery transaction with admin source");
const preparedXdr = await client.prepareBeginRecovery(
  admin.publicKey(),
  oldOwner,
  newOwner
);
log("handoff: sign new-owner auth entry");
const signedXdr = await client.signBeginRecoveryAuth(preparedXdr, destination);
if (signedXdr === preparedXdr) {
  throw new Error("handoff signing did not change the prepared transaction");
}
log("handoff: submit with admin envelope signature");
const handoffResult = await client.submitBeginRecovery(admin, signedXdr);
log(`handoff: begin_recovery tx ${handoffResult.hash}`);
evidence.handoff = {
  preparedXdrLength: preparedXdr.length,
  signedXdrLength: signedXdr.length,
  begin: {
    hash: handoffResult.hash,
    ledger: handoffResult.ledger,
    status: await statusOf("handoff-begin", handoffResult.hash),
  },
};
const handoffPending = await client.recovery(oldOwner);
if (!handoffPending || handoffPending.newOwner !== newOwner) {
  throw new Error("handoff begin did not store the expected recovery");
}
evidence.handoff.pending = handoffPending;
save();
log(
  `handoff: pending recovery newOwner=${handoffPending.newOwner} executableAt=${handoffPending.executableAt}`
);

const handoffCancel = await cancelPending("handoff");
evidence.handoff.cancel = handoffCancel
  ? { hash: handoffCancel.hash, ledger: handoffCancel.ledger }
  : null;

const finalState = await readState();
evidence.finalState = finalState;
if (
  finalState.pendingRecovery !== null ||
  !finalState.oldOwnerHasToken ||
  finalState.newOwnerHasToken
) {
  throw new Error("final state is not restored");
}
save();
log("final state restored: token holder unchanged, no pending recovery");
log(`saved ${output}`);
