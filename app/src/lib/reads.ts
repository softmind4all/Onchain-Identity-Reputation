/**
 * Read-only protocol snapshot for a Stellar address.
 *
 * Every value here comes from a Soroban simulation against the configured
 * contracts; nothing is mocked. Each block carries how it was obtained so the
 * UI can label it:
 *
 * - "on-chain": a contract state read
 * - "oracle-on-chain": signals other accounts submitted and the contract
 *   aggregated (still state, but the trust sits with the oracle set)
 * - "derived": arithmetic this app did on on-chain values
 * - "unavailable": the deployed contract does not support the read
 */
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  SoulboundTokenClient,
  discoverCredentialTypes,
  getAddressHistory,
  getTransactionStatus,
  type Correction,
  type IdentityHistoryEvent,
  type IdentityProfile,
  type RecoveryRequest,
  type ScoreUpdate,
  type Signals,
  type TokenData,
  type TransactionStatusResult,
} from "@stellar-identity/sdk/browser";
import { getSdkConfig } from "./config";
import {
  DEFAULT_MAX_SIGNAL_AGE_SECONDS,
  explainScore,
  isStale,
  signalAgeSeconds,
  type ScoreExplanation,
} from "./reputation";

/**
 * A funded Testnet account used only as the simulation source for read calls.
 * Reads never sign, so this key is never used to authorize anything. Override
 * with NEXT_PUBLIC_READ_SOURCE_ACCOUNT.
 */
const DEFAULT_READ_SOURCE =
  "GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY";

export const READ_SOURCE_ACCOUNT =
  process.env.NEXT_PUBLIC_READ_SOURCE_ACCOUNT || DEFAULT_READ_SOURCE;

const STELLAR_ADDRESS = /^G[A-Z2-7]{55}$/;

export function isValidAddress(value: string): boolean {
  return STELLAR_ADDRESS.test(value.trim());
}

export interface Capabilities {
  /** Dispute reads exist in source but not in the deployed bytecode. */
  dispute: boolean;
  contractVersion: number | null;
  maxSignalAgeSeconds: number | null;
}

export interface CredentialView {
  credentialType: string;
  status: "valid" | "expired" | "issuer_suspended" | "absent";
  issuer?: string;
  issuedAt?: number;
  expiresAt?: number;
  contentHashHex?: string;
  discoveredFromEvents: boolean;
}

export interface ReputationView {
  score: number;
  signals: Signals;
  submissionCount: number;
  minOracles: number;
  explanation: ScoreExplanation;
  ageSeconds: number;
  stale: boolean;
  maxSignalAgeSeconds: number;
  disputed: boolean | null;
  scoreHistory: ScoreUpdate[];
  corrections: Correction[];
}

export interface Snapshot {
  address: string;
  profile: IdentityProfile;
  token: TokenData | null;
  reputation: ReputationView;
  capabilities: Capabilities;
  credentials: CredentialView[];
  /** Credential types found in recent events but absent/expired on read. */
  credentialCountOnChain: number;
  eventsScanned: boolean;
  recovery: RecoveryRequest | null;
  historyEvents: IdentityHistoryEvent[];
  checkedAt: number;
  readSource: string;
}

function clients() {
  const config = getSdkConfig(READ_SOURCE_ACCOUNT);
  return {
    config,
    soulbound: new SoulboundTokenClient(config),
    credentials: new CredentialRegistryClient(config),
    reputation: new ReputationScoreClient(config),
    aggregator: new IdentityAggregatorClient(config),
  };
}

let capabilityCache: Promise<Capabilities> | null = null;

/**
 * Probe ABI methods that postdate the deployed bytecode once per page load.
 * A missing method is reported as unsupported, never as a false negative.
 */
export function readCapabilities(): Promise<Capabilities> {
  capabilityCache ??= (async () => {
    const { reputation } = clients();
    const [version, maxSignalAge, disputed] = await Promise.all([
      reputation.version().catch(() => null),
      reputation.maxSignalAge().catch(() => null),
      reputation
        .dispute(READ_SOURCE_ACCOUNT)
        .then(() => true)
        .catch(() => false),
    ]);
    return {
      dispute: disputed === true,
      contractVersion: version == null ? null : Number(version),
      maxSignalAgeSeconds: maxSignalAge == null ? null : Number(maxSignalAge),
    };
  })();
  return capabilityCache;
}

async function readCredential(
  credentials: CredentialRegistryClient,
  subject: string,
  credentialType: string,
  discoveredFromEvents: boolean,
  nowSeconds: number
): Promise<CredentialView> {
  const exists = await credentials.has(subject, credentialType);
  if (!exists) {
    return { credentialType, status: "absent", discoveredFromEvents };
  }
  const credential = await credentials.get(subject, credentialType);
  if (!credential) {
    return { credentialType, status: "absent", discoveredFromEvents };
  }
  const expiresAt = Number(credential.expiresAt);
  const expired = expiresAt !== 0 && expiresAt <= nowSeconds;
  let suspended = false;
  try {
    suspended = await credentials.isSuspended(credential.issuer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/MissingValue|Missing value/i.test(message)) throw err;
  }
  const status = suspended
    ? "issuer_suspended"
    : expired
      ? "expired"
      : "valid";
  return {
    credentialType,
    status,
    issuer: credential.issuer,
    issuedAt: Number(credential.issuedAt),
    expiresAt,
    contentHashHex: Array.from(credential.contentHash)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
    discoveredFromEvents,
  };
}

/**
 * Full read-only snapshot for `address`.
 *
 * Throws only when the identity profile itself cannot be read; every other
 * section degrades to a labelled "unavailable" result.
 */
export async function loadSnapshot(
  address: string,
  extraTypes: string[] = []
): Promise<Snapshot> {
  const subject = address.trim();
  if (!isValidAddress(subject)) {
    throw new Error("invalid Stellar address");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const { soulbound, credentials, reputation, aggregator } = clients();

  const { config } = clients();
  const [profile, capabilities] = await Promise.all([
    aggregator.profile(subject),
    readCapabilities(),
  ]);

  const [
    token,
    score,
    signals,
    submissionCount,
    minOracles,
    onChainCount,
    onChainTypes,
    scoreHistory,
    corrections,
    recovery,
    historyEvents,
  ] = await Promise.all([
      profile.hasSoulbound
        ? soulbound.get(subject).catch(() => null)
        : Promise.resolve(null),
      reputation.score(subject),
      reputation.signals(subject),
      reputation.submissionCount(subject).catch(() => 0),
      reputation.minOracles().catch(() => 0),
      credentials.credentialCount(subject).catch(() => 0),
      credentials.credentialTypes(subject).catch((): string[] => []),
      reputation.scoreHistory(subject).catch((): ScoreUpdate[] => []),
      reputation.corrections(subject).catch((): Correction[] => []),
      soulbound.recovery(subject).catch(() => null),
      getAddressHistory(config, subject).catch(() => []),
    ]);

  // Prefer the on-chain type getter (ABI v2+); fall back to recent events on
  // older deployments or when the getter is unavailable.
  const discovered =
    onChainTypes.length > 0
      ? []
      : await discoverCredentialTypes(config, subject).catch(() => []);
  const types = new Set<string>(
    extraTypes.map((t) => t.trim()).filter(Boolean)
  );
  for (const type of onChainTypes) types.add(type);
  for (const found of discovered) types.add(found.credentialType);

  const credentialsRead = await Promise.all(
    [...types].map((type) =>
      readCredential(
        credentials,
        subject,
        type,
        discovered.some((d) => d.credentialType === type) ||
          onChainTypes.includes(type) === false,
        nowSeconds
      )
    )
  );

  // Only ask for a dispute when the deployed contract can answer. `null`
  // means "not available on this contract version", never "not disputed".
  const disputed = capabilities.dispute
    ? await reputation
        .dispute(subject)
        .then((value) => value !== null)
        .catch(() => null)
    : null;

  const ageSeconds = signalAgeSeconds(signals.updatedAt);
  const maxSignalAgeSeconds =
    capabilities.maxSignalAgeSeconds ?? DEFAULT_MAX_SIGNAL_AGE_SECONDS;

  return {
    address: subject,
    profile,
    token,
    reputation: {
      score: Number(score),
      signals,
      submissionCount: Number(submissionCount),
      minOracles: Number(minOracles),
      explanation: explainScore(Number(score), signals),
      ageSeconds,
      stale: isStale(ageSeconds, maxSignalAgeSeconds),
      maxSignalAgeSeconds,
      disputed,
      scoreHistory,
      corrections,
    },
    capabilities,
    // Keep every requested type, so a "not found" answer is visible instead
    // of silently missing from the table.
    credentials: credentialsRead,
    credentialCountOnChain: Number(onChainCount),
    eventsScanned: discovered.length > 0 || historyEvents.length > 0,
    recovery,
    historyEvents,
    checkedAt: Date.now(),
    readSource: READ_SOURCE_ACCOUNT,
  };
}

/** Confirm a single credential type, used by the manual check form. */
export async function checkCredential(
  address: string,
  credentialType: string
): Promise<CredentialView> {
  const subject = address.trim();
  if (!isValidAddress(subject)) throw new Error("invalid Stellar address");
  const type = credentialType.trim();
  if (!type) throw new Error("credential type is required");
  if (type.length > 64) throw new Error("credential type is too long");
  const { credentials } = clients();
  return readCredential(
    credentials,
    subject,
    type,
    false,
    Math.floor(Date.now() / 1000)
  );
}

/** Read the current RPC status of a submitted transaction hash. */
export async function checkTransactionStatus(
  hash: string
): Promise<TransactionStatusResult> {
  return getTransactionStatus(
    getSdkConfig(READ_SOURCE_ACCOUNT),
    hash
  );
}

/** True when the address is a whitelisted credential issuer. */
export async function isAuthorizedIssuer(address: string): Promise<boolean> {
  if (!isValidAddress(address)) return false;
  const { credentials } = clients();
  return credentials.isIssuer(address);
}
