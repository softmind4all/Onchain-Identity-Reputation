#!/usr/bin/env node
/**
 * Reference lending integration.
 *
 * `npm start -- <borrowerAddress> [credentialType ...]`
 *
 * This is a read-only integration. The wallet is "connected" by supplying its
 * public key; no signature is needed to read identity, credentials or
 * reputation. A real lender would add its own loan offer, repayment and risk
 * logic around this evidence.
 *
 * The app imports only `@stellar-identity/sdk`. It never imports contract,
 * backend or frontend internals.
 */

import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  discoverCredentialTypes,
} from "@stellar-identity/sdk";
import {
  DEFAULT_LENDING_POLICY,
  evaluateLending,
} from "./policy.mjs";

function usage(message) {
  console.error(`lending-credit: ${message}`);
  console.error(
    "usage: npm start -- <borrowerAddress> [credentialType ...]\n" +
      "required env: SOULBOUND_CONTRACT CREDENTIAL_CONTRACT REPUTATION_CONTRACT AGGREGATOR_CONTRACT STELLAR_SOURCE_ACCOUNT"
  );
  process.exit(2);
}

/** Read a method that newer source defines but the deployed bytecode may not. */
async function optionalRead(promise) {
  try {
    return { available: true, value: await promise };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/MissingValue|Missing value/i.test(message)) {
      return { available: false, value: null };
    }
    throw error;
  }
}

function readConfig() {
  const [address, ...extraTypes] = process.argv.slice(2);
  const wallet = address ?? process.env.WALLET_ADDRESS;
  if (!wallet) usage("borrower address is required");
  try {
    Keypair.fromPublicKey(wallet);
  } catch {
    usage("borrower address must be a valid Stellar public key");
  }

  const contracts = {
    soulboundToken: process.env.SOULBOUND_CONTRACT ?? "",
    credentialRegistry: process.env.CREDENTIAL_CONTRACT ?? "",
    reputationScore: process.env.REPUTATION_CONTRACT ?? "",
    identityAggregator: process.env.AGGREGATOR_CONTRACT ?? "",
  };
  const missing = Object.entries(contracts)
    .filter(([, id]) => !id)
    .map(([name]) => name);
  if (missing.length > 0) usage(`missing contract IDs: ${missing.join(", ")}`);

  const sourceAccount = process.env.STELLAR_SOURCE_ACCOUNT;
  if (!sourceAccount) {
    usage("STELLAR_SOURCE_ACCOUNT must be a public key used for simulation");
  }
  try {
    Keypair.fromPublicKey(sourceAccount);
  } catch {
    usage("STELLAR_SOURCE_ACCOUNT must be a valid public key");
  }

  return {
    address: wallet,
    credentialTypes: [
      ...new Set([...DEFAULT_LENDING_POLICY.requiredCredentials, ...extraTypes]),
    ],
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

async function readCredentials({ client, address, types, now }) {
  const results = [];
  for (const type of types) {
    const present = await client.has(address, type);
    if (!present) {
      results.push({ type, status: "absent", expiresAt: 0 });
      continue;
    }
    const credential = await client.get(address, type);
    if (!credential) {
      results.push({ type, status: "absent", expiresAt: 0 });
      continue;
    }
    const expiresAt = Number(credential.expiresAt);
    const expired = expiresAt !== 0 && expiresAt <= now;
    results.push({
      type,
      status: expired ? "expired" : "valid",
      issuer: credential.issuer,
      issuedAt: Number(credential.issuedAt),
      expiresAt,
    });
  }
  return results;
}

async function main() {
  const { address, credentialTypes, config } = readConfig();
  const now = Math.floor(Date.now() / 1000);

  const aggregator = new IdentityAggregatorClient(config);
  const registry = new CredentialRegistryClient(config);
  const reputation = new ReputationScoreClient(config);

  const [profile, score, signals, minOracles] = await Promise.all([
    aggregator.profile(address),
    reputation.score(address),
    reputation.signals(address),
    reputation.minOracles(),
  ]);
  const dispute = await optionalRead(reputation.dispute(address));
  const maxSignalAge = await optionalRead(reputation.maxSignalAge());

  // Credential types are recovered from recent events where possible, then
  // confirmed by a state read. Events cover only the RPC retention window.
  const discovered = await discoverCredentialTypes(config, address).catch(
    () => []
  );
  const types = [
    ...new Set([
      ...credentialTypes,
      ...discovered.map((item) => item.credentialType),
    ]),
  ];
  const credentials = await readCredentials({
    client: registry,
    address,
    types,
    now,
  });

  const decision = evaluateLending({
    address,
    profile: {
      hasSoulbound: profile.hasSoulbound,
      reputationScore: profile.reputationScore,
      credentialCount: profile.credentialCount,
    },
    credentials,
    reputation: {
      score,
      // true/false are real answers; null means the contract cannot answer.
      disputed: dispute.available ? dispute.value !== null : null,
      dispute: dispute.value,
      signals,
      oracleCount: signals.oracleCount,
      minOracles,
      maxSignalAgeSeconds: maxSignalAge.available
        ? Number(maxSignalAge.value)
        : null,
    },
    nowSeconds: now,
  });

  console.log(
    JSON.stringify(
      {
        ...decision,
        wallet: { address, connected: true, mode: "read-only" },
        credentials,
        abi: {
          disputeStatus: dispute.available ? "supported" : "unavailable",
          maxSignalAge: maxSignalAge.available ? "supported" : "unavailable",
        },
      },
      null,
      2
    )
  );
  process.exitCode = decision.eligible ? 0 : 3;
}

main().catch((error) => {
  console.error(
    `lending-credit: ${error instanceof Error ? error.message : error}`
  );
  process.exit(1);
});
