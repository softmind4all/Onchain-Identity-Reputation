#!/usr/bin/env node
/**
 * TTL keeper entry point.
 *
 * Usage:
 *   TTL_KEEPER_INDEX=./ttl-index.json \
 *   KEEPER_SECRET=S... \
 *   SOROBAN_RPC_URL=https://soroban-testnet.stellar.org \
 *   CREDENTIAL_CONTRACT=C... REPUTATION_CONTRACT=C... \
 *   node scripts/ttl-keeper.mjs
 *
 * The source account must hold enough XLM for one transaction per probe: the
 * keeper commits a TTL extension on chain, and a simulation alone would not.
 * Exit code 1 means at least one entry could not be extended and an operator
 * should investigate.
 */

import { readFile } from "node:fs/promises";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  KeypairSigner,
  ReputationScoreClient,
  SoulboundTokenClient,
} from "@stellar-identity/sdk";
import { parseIndex, runKeeper } from "../src/ttl-keeper.js";

function fail(message) {
  console.error(`ttl-keeper: ${message}`);
  process.exit(2);
}

function readConfig() {
  const indexPath = process.env.TTL_KEEPER_INDEX;
  if (!indexPath) fail("TTL_KEEPER_INDEX is required");

  const secret = process.env.KEEPER_SECRET ?? process.env.ORACLE_SECRET;
  if (!secret) fail("KEEPER_SECRET or ORACLE_SECRET is required");

  const keypair = Keypair.fromSecret(secret);
  const sourceAccount = keypair.publicKey();
  const contracts = {
    soulboundToken: process.env.SOULBOUND_CONTRACT ?? "",
    credentialRegistry: process.env.CREDENTIAL_CONTRACT ?? "",
    reputationScore: process.env.REPUTATION_CONTRACT ?? "",
    identityAggregator: process.env.AGGREGATOR_CONTRACT ?? "",
  };
  if (!Object.values(contracts).some(Boolean)) {
    fail(
      "at least one contract ID is required (SOULBOUND_CONTRACT, CREDENTIAL_CONTRACT, REPUTATION_CONTRACT, AGGREGATOR_CONTRACT)"
    );
  }

  const concurrency = Number(process.env.TTL_KEEPER_CONCURRENCY ?? "4");
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    fail("TTL_KEEPER_CONCURRENCY must be a positive integer");
  }

  return {
    indexPath,
    sourceAccount,
    signer: new KeypairSigner(keypair),
    concurrency,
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

function buildClients(config) {
  const clients = {};
  const { contracts } = config;
  if (contracts.reputationScore) {
    clients.reputation = new ReputationScoreClient(config);
  }
  if (contracts.credentialRegistry) {
    clients.credentials = new CredentialRegistryClient(config);
  }
  if (contracts.soulboundToken) {
    clients.token = new SoulboundTokenClient(config);
  }
  if (contracts.identityAggregator) {
    clients.aggregator = new IdentityAggregatorClient(config);
  }
  return clients;
}

async function main() {
  const { indexPath, concurrency, signer, config } = readConfig();

  let raw;
  try {
    raw = JSON.parse(await readFile(indexPath, "utf8"));
  } catch (error) {
    fail(`cannot read index at ${indexPath}: ${error?.message ?? error}`);
  }

  let index;
  try {
    index = parseIndex(raw);
  } catch (error) {
    fail(error.message);
  }

  const clients = buildClients(config);
  const summary = await runKeeper({
    index,
    clients,
    signer,
    concurrency,
    log: (line) => console.log(line),
  });

  if (summary.failures.length > 0) process.exit(1);
}

main().catch((error) => fail(error?.stack ?? String(error)));
