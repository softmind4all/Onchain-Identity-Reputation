export const SCORE_WEIGHTS: Record<string, number>;
export const DEFAULT_MAX_SIGNAL_AGE_SECONDS: number;
export interface Notice {
  id: string;
  ok: boolean;
  detail: string;
}
export interface LendingPolicy {
  minScore: number;
  requiredCredentials: string[];
  maxSignalAgeSeconds: number;
  minOracleQuorum: number;
  requireKnownDisputeStatus: boolean;
}
export const DEFAULT_LENDING_POLICY: LendingPolicy;
export function explainScore(
  signals: Record<string, unknown> | null | undefined,
  score: number
): {
  score: number;
  computedFromSignals: number;
  weightedSum: number;
  factors: Array<{ signal: string; value: number; weight: number; points: number }>;
};
export function signalAgeSeconds(
  updatedAt: unknown,
  nowSeconds: number
): number | null;
export function evaluateLending(input: {
  address: string;
  profile: { hasSoulbound?: boolean; reputationScore?: number; credentialCount?: number } | null;
  credentials?: Array<{
    type: string;
    status: string;
    expiresAt?: number;
    issuerSuspended?: boolean;
    issuer?: string;
    issuedAt?: number;
  }>;
  reputation: {
    score: number;
    disputed: boolean | null;
    dispute?: unknown;
    signals?: unknown;
    oracleCount?: number;
    minOracles?: number;
    maxSignalAgeSeconds?: number | null;
  };
  nowSeconds?: number;
  policy?: LendingPolicy;
}): {
  address: string;
  eligible: boolean;
  checkedAt: number;
  checks: Notice[];
  warnings: string[];
  reputation: {
    score: number;
    disputed: boolean | null;
    signalAgeSeconds: number | null;
    maxSignalAgeSeconds: number;
    oracleCount: number;
    minOracles: number;
    explanation: ReturnType<typeof explainScore>;
  };
  policy: LendingPolicy;
  disclaimer: string;
};
