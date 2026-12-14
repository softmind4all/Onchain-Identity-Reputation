/**
 * Soroban write/read bridge for the oracle service.
 *
 * Reads simulation through the SDK. Writes are signed with the configured
 * oracle/admin keypair and confirmed before returning.
 */

import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  KeypairSigner,
  ReputationScoreClient,
} from "@stellar-identity/sdk";

function rpcConfig(contracts, sourceAccount) {
  const rpcUrl =
    process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
  if (!sourceAccount) {
    throw new Error(
      "STELLAR_SOURCE_ACCOUNT or ORACLE_SECRET is required"
    );
  }
  return {
    rpcUrl,
    networkPassphrase:
      process.env.NETWORK_PASSPHRASE ??
      "Test SDF Network ; September 2015",
    sourceAccount,
    contracts: {
      soulboundToken: process.env.SOULBOUND_CONTRACT ?? "",
      credentialRegistry: process.env.CREDENTIAL_CONTRACT ?? "",
      reputationScore: process.env.REPUTATION_CONTRACT ?? "",
      identityAggregator: process.env.AGGREGATOR_CONTRACT ?? "",
    },
  };
}

function oracleKeypair() {
  const secret = process.env.ORACLE_SECRET;
  if (!secret) throw new Error("ORACLE_SECRET is not configured");
  return Keypair.fromSecret(secret);
}

function adminKeypair() {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) throw new Error("ADMIN_SECRET is not configured");
  return Keypair.fromSecret(secret);
}

function readSourceAccount() {
  const secret = process.env.ORACLE_SECRET;
  if (secret) return Keypair.fromSecret(secret).publicKey();
  return process.env.STELLAR_SOURCE_ACCOUNT ?? null;
}

/**
 * Read the on-chain credential count. Returns 0 when the registry is not
 * configured; throws when configured but unreachable so a bad signal is not
 * silently reported as zero.
 */
export async function readCredentialCount(address) {
  const contract = process.env.CREDENTIAL_CONTRACT;
  if (!contract) return 0;
  const client = new CredentialRegistryClient(
    rpcConfig({}, readSourceAccount())
  );
  return client.credentialCount(address);
}

/**
 * Submit reputation signals as the configured oracle with evidence provenance.
 * The SDK supplies the next per-oracle nonce; a concurrent submission from the
 * same oracle can race on that nonce, so retry a bounded number of times when
 * the contract reports `nonce must increase`.
 */
export async function submitSignals(address, signals, evidence) {
  const contract = process.env.REPUTATION_CONTRACT;
  if (!contract) throw new Error("REPUTATION_CONTRACT is not configured");
  if (!evidence || !(evidence.evidenceHash instanceof Uint8Array)) {
    throw new Error("evidenceHash is required");
  }
  if (evidence.evidenceHash.length !== 32) {
    throw new Error("evidenceHash must be exactly 32 bytes");
  }
  if (!evidence.evidenceUri) {
    throw new Error("evidenceUri is required");
  }
  const keypair = oracleKeypair();
  const client = new ReputationScoreClient(
    rpcConfig({}, keypair.publicKey())
  );
  const signer = new KeypairSigner(keypair);
  const submission = {
    evidenceHash: evidence.evidenceHash,
    evidenceUri: evidence.evidenceUri,
  };
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await client.submitSignals(
        signer,
        keypair.publicKey(),
        address,
        signals,
        submission
      );
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      if (!/nonce must increase/i.test(message)) throw err;
    }
  }
  throw lastError;
}

export async function addIssuer(issuer) {
  const keypair = adminKeypair();
  const client = new CredentialRegistryClient(
    rpcConfig({}, keypair.publicKey())
  );
  return client.addIssuer(new KeypairSigner(keypair), issuer);
}

export async function removeIssuer(issuer) {
  const keypair = adminKeypair();
  const client = new CredentialRegistryClient(
    rpcConfig({}, keypair.publicKey())
  );
  return client.removeIssuer(new KeypairSigner(keypair), issuer);
}

export async function addOracle(oracle) {
  const keypair = adminKeypair();
  const client = new ReputationScoreClient(
    rpcConfig({}, keypair.publicKey())
  );
  return client.addOracle(new KeypairSigner(keypair), oracle);
}

export async function removeOracle(oracle) {
  const keypair = adminKeypair();
  const client = new ReputationScoreClient(
    rpcConfig({}, keypair.publicKey())
  );
  return client.removeOracle(new KeypairSigner(keypair), oracle);
}
