#!/usr/bin/env node
/**
 * Read-only Testnet verification for the deployed contracts.
 *
 * Calls every read method the web app depends on against the public Soroban
 * RPC endpoint and reports the result for each one. It never signs or submits
 * a transaction, so it is safe to run against the live deployment at any time.
 *
 * Usage:
 *   node scripts/verify-testnet-reads.mjs [subject]
 *
 * Defaults to the subject recorded in TESTNET_DEPLOYMENT_EVIDENCE.md. The
 * subject is used as the simulation source account, so it must already exist
 * on Testnet.
 */
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  SoulboundTokenClient,
} from "../dist/browser.js";

const RPC_URL = process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE =
  process.env.STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015";
const SUBJECT =
  process.argv[2] ?? "GBGHGO7PK5LSJY3KTJSK6TSGQH5CIJAE7TZGI4IUALY2H5KT2TZGVBBD";

const contracts = {
  soulboundToken:
    process.env.SOULBOUND_CONTRACT ??
    "CAFPJ3L23BCNMZNA34K6YJDT5Y7DND5K3ZSMXTHRIS4LO77OLOXS7H2T",
  credentialRegistry:
    process.env.CREDENTIAL_CONTRACT ??
    "CCKLYDJPO6Q5B4SNPDPIF7ON3ZDUUBAEF3STQ6RE5IZMDFZMKEUM2OAG",
  reputationScore:
    process.env.REPUTATION_CONTRACT ??
    "CDPEJ4PEGXZVPTCPTBLKDYWLOGKQFA4VJFG5NGXQML6WYUMS7XGGGDWW",
  identityAggregator:
    process.env.AGGREGATOR_CONTRACT ??
    "CBYLHODKGQ7GZMHGGSVKXVRG2C5V7P6L4QXMGZOF2UIY22KUGWJVMCJB",
};

const config = {
  rpcUrl: RPC_URL,
  networkPassphrase: PASSPHRASE,
  sourceAccount: SUBJECT,
  contracts,
};

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

const sbt = new SoulboundTokenClient(config);
const credentials = new CredentialRegistryClient(config);
const reputation = new ReputationScoreClient(config);
const aggregator = new IdentityAggregatorClient(config);

check("soulbound.has(subject)", () => sbt.has(SUBJECT));
check("credentialRegistry.credentialCount(subject)", () =>
  credentials.credentialCount(SUBJECT)
);
check("reputation.score(subject)", () => reputation.score(SUBJECT));
check("reputation.signals(subject)", () => reputation.signals(SUBJECT));
check("reputation.oracles()", () => reputation.oracles());
check("reputation.minOracles()", () => reputation.minOracles());
check("reputation.submissionCount(subject)", () =>
  reputation.submissionCount(SUBJECT)
);
check("aggregator.profile(subject)", () => aggregator.profile(SUBJECT));
// ABI methods that exist in source but may postdate the deployed bytecode.
check("reputation.version()", () => reputation.version());
check("reputation.disputeWindow()", () => reputation.disputeWindow());
check("reputation.maxSignalAge()", () => reputation.maxSignalAge());

let failed = 0;
console.log(`RPC: ${RPC_URL}`);
console.log(`Subject/source account: ${SUBJECT}\n`);

for (const { name, fn } of checks) {
  try {
    const value = await fn();
    // Signals and provenance carry bigint fields (u64 on chain).
    const printable = JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item
    );
    console.log(`ok    ${name} = ${printable}`);
  } catch (err) {
    failed += 1;
    const reason = err instanceof Error ? err.message : String(err);
    console.log(`FAIL  ${name} — ${reason.split("\n")[0]}`);
  }
}

console.log(`\n${checks.length - failed}/${checks.length} read calls succeeded`);
process.exit(failed === 0 ? 0 : 1);
