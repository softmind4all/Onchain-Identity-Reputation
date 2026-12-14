/**
 * Read a method that newer source may define but deployed bytecode may not.
 *
 * Calling a function the deployed WASM does not export fails with
 * `HostError: Error(WasmVm, MissingValue)`. The Testnet deployment predates
 * parts of the current ABI (disputes, signal ageing, provenance, `version`),
 * so those reads fall back to `null` instead of failing the whole endpoint.
 * Every other error is rethrown so real failures stay visible.
 */
/** Explicit sentinel: `undefined` would trigger the default `null`. */
const ABI_UNAVAILABLE = Symbol("abi-unavailable");

async function optionalAbiRead(promise, fallback = null) {
  try {
    return await promise;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/MissingValue|Missing value/i.test(message)) return fallback;
    throw err;
  }
}

/**
 * SDK-backed read adapter for the `/v1` protocol API.
 *
 * Clients are constructed lazily so the process can start with only some
 * contracts configured; an endpoint that needs a missing contract returns
 * `CONTRACT_NOT_CONFIGURED` instead of failing at boot.
 *
 * Read calls never write to the network. They still need a source account for
 * Soroban simulation, so configure `KEEPER_SECRET`, `ORACLE_SECRET` or
 * `STELLAR_SOURCE_ACCOUNT`.
 */

import { Keypair } from "@stellar/stellar-sdk";
import { SCORE_WEIGHTS, SCORE_VERSION, ContractNotConfiguredError } from "./protocol-api.js";

// Imported lazily: the built SDK is only needed once an endpoint actually
// reads, which keeps `createApp()` loadable without building the SDK first.
let sdkModule;
async function sdk() {
  sdkModule ??= await import("@stellar-identity/sdk");
  return sdkModule;
}

function hex(bytes) {
  if (!bytes) return "";
  return Buffer.from(bytes).toString("hex");
}

function jsonSafe(value) {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return hex(value);
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = jsonSafe(item);
    return out;
  }
  return value;
}

function mapScoreHistory(history) {
  return history.map((entry) => ({
    oracle: entry.oracle,
    nonce: Number(entry.nonce),
    submittedScore: entry.submittedScore,
    aggregateScore: entry.aggregateScore,
    updatedAt: Number(entry.updatedAt),
  }));
}

function mapCorrections(corrections) {
  return corrections.map((entry) => ({
    resolver: entry.resolver,
    reason: entry.reason,
    evidenceHash: hex(entry.evidenceHash),
    clearSignals: entry.clearSignals,
    resolvedAt: Number(entry.resolvedAt),
    priorScore: entry.priorScore,
    newScore: entry.newScore,
  }));
}

function readSourceAccount(env) {
  const secret = env.KEEPER_SECRET ?? env.ORACLE_SECRET;
  if (secret) return Keypair.fromSecret(secret).publicKey();
  return env.STELLAR_SOURCE_ACCOUNT ?? null;
}

export function createProtocolReader(env = process.env) {
  const sourceAccount = readSourceAccount(env);
  const config = {
    rpcUrl: env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org",
    networkPassphrase:
      env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
    sourceAccount,
    contracts: {
      soulboundToken: env.SOULBOUND_CONTRACT ?? "",
      credentialRegistry: env.CREDENTIAL_CONTRACT ?? "",
      reputationScore: env.REPUTATION_CONTRACT ?? "",
      identityAggregator: env.AGGREGATOR_CONTRACT ?? "",
    },
  };

  let credentials;
  let reputation;
  let aggregator;

  function requireSource() {
    if (!sourceAccount) {
      throw new Error(
        "a read source account is required; set KEEPER_SECRET, ORACLE_SECRET or STELLAR_SOURCE_ACCOUNT"
      );
    }
  }

  async function credentialClient() {
    if (!config.contracts.credentialRegistry) {
      throw new ContractNotConfiguredError("credentialRegistry");
    }
    requireSource();
    if (!credentials) {
      const { CredentialRegistryClient } = await sdk();
      credentials = new CredentialRegistryClient(config);
    }
    return credentials;
  }

  async function reputationClient() {
    if (!config.contracts.reputationScore) {
      throw new ContractNotConfiguredError("reputationScore");
    }
    requireSource();
    if (!reputation) {
      const { ReputationScoreClient } = await sdk();
      reputation = new ReputationScoreClient(config);
    }
    return reputation;
  }

  async function aggregatorClient() {
    if (!config.contracts.identityAggregator) {
      throw new ContractNotConfiguredError("identityAggregator");
    }
    requireSource();
    if (!aggregator) {
      const { IdentityAggregatorClient } = await sdk();
      aggregator = new IdentityAggregatorClient(config);
    }
    return aggregator;
  }

  return {
    metadata() {
      return {
        network: {
          rpcUrl: config.rpcUrl,
          passphrase: config.networkPassphrase,
        },
        contracts: { ...config.contracts },
        scoreVersion: SCORE_VERSION,
        scoreWeights: { ...SCORE_WEIGHTS },
      };
    },

    async identityProfile(address) {
      const profile = await (await aggregatorClient()).profile(address);
      return {
        hasSoulbound: profile.hasSoulbound,
        reputationScore: profile.reputationScore,
        credentialCount: profile.credentialCount,
      };
    },

    async credentialCount(address) {
      return (await credentialClient()).credentialCount(address);
    },

    /**
     * Enumerate stored credential types for a subject. Returns `null` when the
     * deployed bytecode predates ABI v2 (missing getter).
     */
    async credentialTypes(address) {
      const client = await credentialClient();
      const types = await optionalAbiRead(
        client.credentialTypes(address),
        ABI_UNAVAILABLE
      );
      return types === ABI_UNAVAILABLE ? null : types;
    },

    /**
     * Returns `null` when no credential exists, so the API can distinguish
     * "absent" from "revoked" (both have no record; revocation is an event).
     */
    async credential(subject, credentialType) {
      const client = await credentialClient();
      if (!(await client.has(subject, credentialType))) return null;
      const credential = await client.get(subject, credentialType);
      // A credential from a suspended issuer verifies as invalid on chain even
      // when it has not expired. Older deployed bytecode has no
      // `is_suspended`, so `null` means "cannot answer" and must be reported
      // as unknown, never as active.
      const suspended = await optionalAbiRead(
        client.isSuspended(credential.issuer),
        null
      );
      return {
        issuer: credential.issuer,
        subject: credential.subject,
        credentialType: credential.credentialType,
        contentHash: hex(credential.contentHash),
        issuedAt: Number(credential.issuedAt),
        expiresAt: Number(credential.expiresAt),
        issuerSuspended: suspended,
      };
    },

    async isIssuer(address) {
      return (await credentialClient()).isIssuer(address);
    },

    /**
     * `undefined` means the deployed bytecode cannot answer (method missing).
     * `null` means it answered and no dispute is open. Never return `null` for
     * an unsupported method: that would report a false "not disputed".
     */
    async dispute(address) {
      const dispute = await optionalAbiRead(
        (await reputationClient()).dispute(address),
        ABI_UNAVAILABLE
      );
      if (dispute === ABI_UNAVAILABLE) return undefined;
      if (!dispute) return null;
      return {
        challenger: dispute.challenger,
        openedAt: Number(dispute.openedAt),
      };
    },

    async reputation(address) {
      const client = await reputationClient();
      const [
        score,
        signals,
        disputeValue,
        minOracles,
        maxSignalAge,
        weights,
        credentialRegistry,
        history,
        corrections,
      ] = await Promise.all([
        client.score(address),
        client.signals(address),
        optionalAbiRead(client.dispute(address), ABI_UNAVAILABLE),
        client.minOracles(),
        optionalAbiRead(client.maxSignalAge()),
        optionalAbiRead(client.weights(), ABI_UNAVAILABLE),
        optionalAbiRead(client.credentialRegistry(), ABI_UNAVAILABLE),
        optionalAbiRead(client.scoreHistory(address), ABI_UNAVAILABLE),
        optionalAbiRead(client.corrections(address), ABI_UNAVAILABLE),
      ]);
      const disputeAvailable = disputeValue !== ABI_UNAVAILABLE;
      return {
        score,
        // null means "cannot answer", not "clear". See `dispute()` above.
        disputed: disputeAvailable ? disputeValue !== null : null,
        disputeAvailable,
        dispute:
          disputeAvailable && disputeValue
            ? {
                challenger: disputeValue.challenger,
                openedAt: Number(disputeValue.openedAt),
              }
            : null,
        signals: {
          txVolume: signals.txVolume,
          credentialCount: signals.credentialCount,
          governanceVotes: signals.governanceVotes,
          accountAgeDays: signals.accountAgeDays,
          defiInteractions: signals.defiInteractions,
          updatedAt: Number(signals.updatedAt),
          oracleCount: signals.oracleCount,
        },
        oracleCount: signals.oracleCount,
        minOracles,
        maxSignalAge: maxSignalAge == null ? null : Number(maxSignalAge),
        weights: weights === ABI_UNAVAILABLE ? null : weights,
        credentialRegistry:
          credentialRegistry === ABI_UNAVAILABLE ? null : credentialRegistry,
        scoreHistory:
          history === ABI_UNAVAILABLE ? null : mapScoreHistory(history),
        corrections:
          corrections === ABI_UNAVAILABLE ? null : mapCorrections(corrections),
      };
    },

    /** On-chain correction history for a subject, or null on pre-v4 ABI. */
    async corrections(address) {
      const client = await reputationClient();
      const corrections = await optionalAbiRead(
        client.corrections(address),
        ABI_UNAVAILABLE
      );
      return corrections === ABI_UNAVAILABLE ? null : mapCorrections(corrections);
    },

    /** Recent score update history for a subject, or null on pre-v4 ABI. */
    async scoreHistory(address) {
      const client = await reputationClient();
      const history = await optionalAbiRead(
        client.scoreHistory(address),
        ABI_UNAVAILABLE
      );
      return history === ABI_UNAVAILABLE ? null : mapScoreHistory(history);
    },

    /** Recent on-chain events mentioning an address (bounded RPC window). */
    async history(address) {
      requireSource();
      const { getAddressHistory } = await sdk();
      const events = await getAddressHistory(config, address);
      return jsonSafe(events);
    },

    async oracles() {
      const client = await reputationClient();
      const [oracles, minOracles, version] = await Promise.all([
        client.oracles(),
        client.minOracles(),
        optionalAbiRead(client.version()),
      ]);
      const withProvenance = await Promise.all(
        oracles.map(async (address) => {
          const provenance = await optionalAbiRead(
            client.oracleProvenance(address)
          );
          return {
            address,
            provenance: provenance
              ? {
                  name: provenance.name,
                  url: provenance.url,
                  recordedAt: Number(provenance.recordedAt),
                }
              : null,
          };
        })
      );
      return { oracles: withProvenance, minOracles, version };
    },
  };
}
