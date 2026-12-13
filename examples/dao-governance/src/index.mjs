#!/usr/bin/env node
/**
 * Reference DAO integration.
 *
 * `npm start -- <memberAddress> [credentialType ...] [--proposal MOCK-ID]`
 *
 * Read-only. The wallet is connected by supplying its public key. The
 * governance proposal is a clearly labelled mock; the identity, credential
 * and reputation reads are real protocol reads through the public SDK.
 */

import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  discoverCredentialTypes,
} from "@stellar-identity/sdk";
import {
  DEFAULT_GOVERNANCE_POLICY,
  evaluateVotingEligibility,
} from "./policy.mjs";
import { MOCK_PROPOSALS, findProposal } from "./proposals.mjs";

function usage(message) {
  console.error(`dao-governance: ${message}`);
  console.error(
    "usage: npm start -- <memberAddress> [credentialType ...] [--proposal MOCK-001]\n" +
      "required env: SOULBOUND_CONTRACT CREDENTIAL_CONTRACT REPUTATION_CONTRACT AGGREGATOR_CONTRACT STELLAR_SOURCE_ACCOUNT"
  );
  process.exit(2);
}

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
  const args = process.argv.slice(2);
  const proposalFlag = args.indexOf("--proposal");
  const proposalId = proposalFlag >= 0 ? args[proposalFlag + 1] : null;
  const positional = proposalFlag >= 0 ? args.slice(0, proposalFlag) : args;
  const [address, ...extraTypes] = positional;
  const wallet = address ?? process.env.WALLET_ADDRESS;
  if (!wallet) usage("member address is required");
  try {
    Keypair.fromPublicKey(wallet);
  } catch {
    usage("member address must be a valid Stellar public key");
  }

  const proposal = proposalId ? findProposal(proposalId) : MOCK_PROPOSALS[0];
  if (proposalId && !proposal) usage(`unknown mock proposal: ${proposalId}`);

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
    proposal,
    credentialTypes: [
      ...new Set([...DEFAULT_GOVERNANCE_POLICY.requiredCredentials, ...extraTypes]),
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
    results.push({
      type,
      status: expiresAt !== 0 && expiresAt <= now ? "expired" : "valid",
      issuer: credential.issuer,
      issuedAt: Number(credential.issuedAt),
      expiresAt,
    });
  }
  return results;
}

async function main() {
  const { address, proposal, credentialTypes, config } = readConfig();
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

  const decision = evaluateVotingEligibility({
    address,
    profile: {
      hasSoulbound: profile.hasSoulbound,
      reputationScore: profile.reputationScore,
      credentialCount: profile.credentialCount,
    },
    credentials,
    reputation: {
      score,
      disputed: dispute.available ? dispute.value !== null : null,
      dispute: dispute.value,
      signals,
      oracleCount: signals.oracleCount,
      minOracles,
      maxSignalAgeSeconds: maxSignalAge.available
        ? Number(maxSignalAge.value)
        : null,
    },
    proposal,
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
    `dao-governance: ${error instanceof Error ? error.message : error}`
  );
  process.exit(1);
});
