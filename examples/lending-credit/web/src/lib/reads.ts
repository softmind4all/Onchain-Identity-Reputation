import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  discoverCredentialTypes,
  type Correction,
  type Credential,
  type CredentialStatus,
  type Dispute,
  type IdentityProfile,
  type OracleProvenance,
  type ScoreUpdate,
  type Signals,
  type StellarIdentityConfig,
} from "@stellar-identity/sdk/browser";
import {
  DEFAULT_LENDING_POLICY,
  evaluateLending,
  type Notice,
  type LendingPolicy,
} from "./policy";

export interface CredentialRow {
  type: string;
  status: CredentialStatus;
  issuer?: string;
  issuerSuspended: boolean;
  issuedAt?: number;
  expiresAt: number;
  contentHash?: string;
}

export interface OracleRow {
  oracle: string;
  provenance: OracleProvenance | null;
}

export interface Application {
  address: string;
  profile: IdentityProfile;
  credentials: CredentialRow[];
  reputation: {
    score: number;
    signals: Signals;
    oracleCount: number;
    minOracles: number;
    disputed: boolean | null;
    dispute: Dispute | null;
    maxSignalAgeSeconds: number | null;
    credentialRegistry: string | null;
    weights: number[] | null;
    corrections: Correction[] | null;
    scoreHistory: ScoreUpdate[] | null;
    oracles: OracleRow[] | null;
  };
  decision: ReturnType<typeof evaluateLending>;
  readAt: number;
}

interface OptionalResult<T> {
  available: boolean;
  value: T | null;
}

async function optionalRead<T>(
  promise: Promise<T>
): Promise<OptionalResult<T>> {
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

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toRow(type: string, credential: Credential | null, status: CredentialStatus, issuerSuspended: boolean): CredentialRow {
  if (!credential) {
    return { type, status, issuerSuspended, expiresAt: 0 };
  }
  return {
    type,
    status,
    issuer: credential.issuer,
    issuerSuspended,
    issuedAt: Number(credential.issuedAt),
    expiresAt: Number(credential.expiresAt),
    contentHash: bytesToHex(credential.contentHash),
  };
}

export async function loadApplication({
  config,
  address,
  nowSeconds = Math.floor(Date.now() / 1000),
  policy = DEFAULT_LENDING_POLICY,
}: {
  config: StellarIdentityConfig;
  address: string;
  nowSeconds?: number;
  policy?: LendingPolicy;
}): Promise<Application> {
  const aggregator = new IdentityAggregatorClient(config);
  const registry = new CredentialRegistryClient(config);
  const reputation = new ReputationScoreClient(config);

  const [profile, score, signals, minOracles] = await Promise.all([
    aggregator.profile(address),
    reputation.score(address),
    reputation.signals(address),
    reputation.minOracles(),
  ]);

  const [
    dispute,
    maxSignalAge,
    credentialRegistry,
    weights,
    corrections,
    scoreHistory,
    typeRead,
  ] = await Promise.all([
    optionalRead(reputation.dispute(address)),
    optionalRead(reputation.maxSignalAge()),
    optionalRead(reputation.credentialRegistry()),
    optionalRead(reputation.weights()),
    optionalRead(reputation.corrections(address)),
    optionalRead(reputation.scoreHistory(address)),
    optionalRead(registry.credentialTypes(address)),
  ]);

  const types = new Set<string>(policy.requiredCredentials);
  if (typeRead.available && Array.isArray(typeRead.value)) {
    for (const type of typeRead.value) types.add(String(type));
  } else {
    const discovered = await discoverCredentialTypes(config, address).catch(
      () => []
    );
    for (const item of discovered) types.add(item.credentialType);
  }

  const credentials: CredentialRow[] = [];
  for (const type of types) {
    const result = await registry.credentialStatus(address, type);
    credentials.push(
      toRow(type, result.credential, result.status, result.issuerSuspended)
    );
  }

  const oracleListRead = await optionalRead(reputation.oracles());
  let oracles: OracleRow[] | null = null;
  if (oracleListRead.available && Array.isArray(oracleListRead.value)) {
    oracles = await Promise.all(
      oracleListRead.value.map(async (oracle) => ({
        oracle,
        provenance: await reputation
          .oracleProvenance(oracle)
          .catch(() => null),
      }))
    );
  }

  const disputed = dispute.available ? dispute.value !== null : null;
  const decision = evaluateLending({
    address,
    profile: {
      hasSoulbound: profile.hasSoulbound,
      reputationScore: profile.reputationScore,
      credentialCount: profile.credentialCount,
    },
    credentials: credentials.map((row) => ({
      type: row.type,
      status: row.status,
      expiresAt: row.expiresAt,
      issuerSuspended: row.issuerSuspended,
      issuer: row.issuer,
      issuedAt: row.issuedAt,
    })),
    reputation: {
      score,
      disputed,
      dispute: dispute.value,
      signals,
      oracleCount: signals.oracleCount,
      minOracles,
      maxSignalAgeSeconds: maxSignalAge.available
        ? Number(maxSignalAge.value ?? 0)
        : null,
    },
    nowSeconds,
    policy,
  });

  return {
    address,
    profile,
    credentials,
    reputation: {
      score,
      signals,
      oracleCount: signals.oracleCount,
      minOracles,
      disputed,
      dispute: dispute.value,
      maxSignalAgeSeconds: maxSignalAge.available
        ? Number(maxSignalAge.value ?? 0)
        : null,
      credentialRegistry:
        credentialRegistry.available && credentialRegistry.value != null
          ? String(credentialRegistry.value)
          : null,
      weights:
        weights.available && Array.isArray(weights.value)
          ? weights.value.map(Number)
          : null,
      corrections: corrections.available ? corrections.value ?? [] : null,
      scoreHistory: scoreHistory.available ? scoreHistory.value ?? [] : null,
      oracles,
    },
    decision,
    readAt: nowSeconds,
  };
}

export type { Notice };
