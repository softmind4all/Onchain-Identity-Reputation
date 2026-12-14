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
}

export interface TransactionResult<T = unknown> {
  hash: string;
  ledger?: number;
  value?: T;
}
