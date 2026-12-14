// Mirrors the Soroban contract types for use in TypeScript clients.

export interface RecoveryRequest {
  newOwner: string;
  requestedAt: bigint;
  executableAt: bigint;
}

export interface TokenData {
  uri: string;
  issuedAt: bigint;
}

export interface Credential {
  issuer: string;
  subject: string;
  credentialType: string;
  contentHash: Uint8Array;
  issuedAt: bigint;
  expiresAt: bigint; // 0 = no expiry
}

export interface Signals {
  txVolume: number;
  credentialCount: number;
  governanceVotes: number;
  accountAgeDays: number;
  defiInteractions: number;
  updatedAt: bigint;
  /** Number of oracle submissions represented by the aggregate. */
  oracleCount: number;
}

/** One oracle's stored submission for one subject, including evidence. */
export interface Submission {
  txVolume: number;
  credentialCount: number;
  governanceVotes: number;
  accountAgeDays: number;
  defiInteractions: number;
  updatedAt: bigint;
  nonce: bigint;
  evidenceHash: Uint8Array;
  evidenceUri: string;
}

/** One aggregate score movement recorded on chain. */
export interface ScoreUpdate {
  oracle: string;
  nonce: bigint;
  submittedScore: number;
  aggregateScore: number;
  updatedAt: bigint;
}

/** A dispute resolution with a reason and evidence commitment. */
export interface Correction {
  resolver: string;
  reason: string;
  evidenceHash: Uint8Array;
  clearSignals: boolean;
  resolvedAt: bigint;
  priorScore: number;
  newScore: number;
}

/** Admin-attested operator record for an authorized oracle. */
export interface OracleProvenance {
  name: string;
  /** Operator record URL (homepage, governance page, evidence bundle). */
  url: string;
  recordedAt: bigint;
}

/** An open dispute that freezes a subject's score pending admin review. */
export interface Dispute {
  challenger: string;
  openedAt: bigint;
}

export interface IdentityProfile {
  subject: string;
  hasSoulbound: boolean;
  reputationScore: number;
  credentialCount: number;
}

export interface StellarIdentityConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contracts: {
    soulboundToken: string;
    credentialRegistry: string;
    reputationScore: string;
    identityAggregator: string;
  };
  /**
   * Public key used as the source account for read-only simulations.
   * Soroban RPC requires a source account to simulate an invocation. It does
   * not need to sign anything and does not need to be the caller.
   */
  sourceAccount?: string;
  /** Optional base fee in stroops. Defaults to the SDK BASE_FEE. */
  fee?: string;
  /** Seconds to wait for transaction confirmation. Defaults to 30. */
  timeoutSeconds?: number;
}

/** Oracle-submitted signals; the aggregate fields are computed on-chain. */
export type SignalInput = Omit<Signals, "updatedAt" | "oracleCount">;

/** Evidence commitment accompanying an oracle submission. */
export interface SubmissionEvidence {
  /** Strictly increasing per-oracle nonce. Omit to read and increment it. */
  nonce?: bigint | number;
  /** SHA-256 of the canonical off-chain evidence bundle (32 bytes). */
  evidenceHash: Uint8Array;
  /** Bounded reference to the evidence (for example urn:sha256:<hex> or URL). */
  evidenceUri: string;
}

export type CredentialStatus =
  | "valid"
  | "expired"
  | "issuer_suspended"
  | "absent";

export interface CredentialStatusResult {
  status: CredentialStatus;
  credential: Credential | null;
  issuerSuspended: boolean;
}

export interface TransactionStatusResult {
  hash: string;
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger?: number;
  ledgerClosedAt?: string;
}

/**
 * Abstraction over a signing wallet. `KeypairSigner` implements this for
 * scripts/backends; the frontend adapts Freighter to the same interface.
 */
export interface Signer {
  publicKey(): string;
  signTransaction(
    xdr: string,
    opts: { networkPassphrase: string; address?: string }
  ): Promise<string>;
  /**
   * Signs a Soroban authorization preimage when a transaction requires more
   * than the envelope signer. Required for multi-party auth entry signing.
   */
  signAuthEntry?(
    preimageXdr: string,
    opts: { networkPassphrase: string; address?: string }
  ): Promise<Uint8Array>;
}

export interface TransactionResult<T = unknown> {
  hash: string;
  ledger?: number;
  value?: T;
}
