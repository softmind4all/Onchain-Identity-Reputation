#!/usr/bin/env node
/**
 * CLI: `npm start -- <address> [credentialType ...]`
 *
 * Reads only. Requires contract IDs and a public source account for Soroban
 * simulation; never needs a secret key.
 */

import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  discoverCredentialTypes,
} from "@stellar-identity/sdk";
import { buildReport } from "./report.mjs";

function usage(message) {
  console.error(`identity-verifier: ${message}`);
  console.error(
    "usage: npm start -- <address> [credentialType ...]\n" +
      "required env: SOULBOUND_CONTRACT CREDENTIAL_CONTRACT REPUTATION_CONTRACT AGGREGATOR_CONTRACT STELLAR_SOURCE_ACCOUNT"
  );
  process.exit(2);
}

function readConfig() {
  const [address, ...credentialTypes] = process.argv.slice(2);
  if (!address) usage("address is required");

  const contracts = {
    soulboundToken: process.env.SOULBOUND_CONTRACT ?? "",
    credentialRegistry: process.env.CREDENTIAL_CONTRACT ?? "",
    reputationScore: process.env.REPUTATION_CONTRACT ?? "",
    identityAggregator: process.env.AGGREGATOR_CONTRACT ?? "",
  };
  const missing = Object.entries(contracts)
    .filter(([, id]) => !id)
    .map(([name]) => name);
  if (missing.length > 0) {
    usage(`missing contract IDs: ${missing.join(", ")}`);
  }

  const sourceAccount = process.env.STELLAR_SOURCE_ACCOUNT;
  if (!sourceAccount || !Keypair.fromPublicKey(sourceAccount)) {
    usage("STELLAR_SOURCE_ACCOUNT must be a valid public key");
  }

  return {
    address,
    credentialTypes,
    contracts,
    config: {
      rpcUrl:
        process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org",
      networkPassphrase:
        process.env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
      sourceAccount,
      contracts,
    },
  };
}

async function main() {
  const { address, credentialTypes, config } = readConfig();
  const clients = {
    aggregator: new IdentityAggregatorClient(config),
    credentials: new CredentialRegistryClient(config),
    reputation: new ReputationScoreClient(config),
    // Optional: recover credential types from recent contract events.
    discover: (address) =>
      discoverCredentialTypes(config, address).catch(() => []),
  };

  const report = await buildReport({ clients, address, credentialTypes });
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(
    `identity-verifier: ${error instanceof Error ? error.message : error}`
  );
  process.exit(1);
});
