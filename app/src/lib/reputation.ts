/**
 * Reputation score explanation.
 *
 * Mirrors the scoring model implemented by `contracts/reputation-score`:
 * every signal is 0-100 and is weighted out of 1000 total points.
 *
 *   score = min(1000, floor(sum(signal * weight) / 100))
 *
 * Keeping this in one place lets the UI show the arithmetic it used and lets
 * the reader compare it with the on-chain score. A mismatch is surfaced
 * instead of hidden, because it means the deployed contract uses a different
 * model than this build.
 */
import type { Signals } from "@stellar-identity/sdk/browser";

export const SCORE_WEIGHTS = {
  txVolume: 250,
  credentialCount: 300,
  governanceVotes: 150,
  accountAgeDays: 150,
  defiInteractions: 150,
} as const;

export type SignalKey = keyof typeof SCORE_WEIGHTS;

export interface ScoreFactor {
  key: SignalKey;
  label: string;
  value: number;
  weight: number;
  points: number;
}

export interface ScoreExplanation {
  computed: number;
  factors: ScoreFactor[];
  matchesOnChain: boolean;
}

const LABELS: Record<SignalKey, string> = {
  txVolume: "Transaction volume",
  credentialCount: "Valid credentials",
  governanceVotes: "Governance participation",
  accountAgeDays: "Account age",
  defiInteractions: "DeFi interactions",
};

function clampSignal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function computeScore(signals: Signals): number {
  const total = (Object.keys(SCORE_WEIGHTS) as SignalKey[]).reduce(
    (sum, key) => sum + clampSignal(signals[key]) * SCORE_WEIGHTS[key],
    0
  );
  return Math.min(1000, Math.floor(total / 100));
}

export function explainScore(
  onChainScore: number,
  signals: Signals
): ScoreExplanation {
  const factors = (Object.keys(SCORE_WEIGHTS) as SignalKey[]).map((key) => {
    const value = clampSignal(signals[key]);
    return {
      key,
      label: LABELS[key],
      value,
      weight: SCORE_WEIGHTS[key],
      points: Math.floor((value * SCORE_WEIGHTS[key]) / 100),
    };
  });
  const computed = computeScore(signals);
  return { computed, factors, matchesOnChain: computed === onChainScore };
}

/** Age of the newest oracle submission, in seconds. */
export function signalAgeSeconds(updatedAt: bigint, nowMs = Date.now()): number {
  const updatedSeconds = Number(updatedAt);
  if (!Number.isFinite(updatedSeconds) || updatedSeconds <= 0) return 0;
  return Math.max(0, Math.floor(nowMs / 1000) - updatedSeconds);
}

/** Default freshness window used when the contract does not expose one. */
export const DEFAULT_MAX_SIGNAL_AGE_SECONDS = 7 * 24 * 60 * 60;

export function isStale(ageSeconds: number, maxAgeSeconds = DEFAULT_MAX_SIGNAL_AGE_SECONDS): boolean {
  return ageSeconds > maxAgeSeconds;
}

export function formatAge(ageSeconds: number): string {
  if (ageSeconds <= 0) return "unknown";
  const days = Math.floor(ageSeconds / 86_400);
  if (days >= 1) return `${days} day${days === 1 ? "" : "s"} ago`;
  const hours = Math.floor(ageSeconds / 3_600);
  if (hours >= 1) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const minutes = Math.max(1, Math.floor(ageSeconds / 60));
  return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
}

export function formatTimestamp(seconds: number | bigint): string {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "not recorded";
  return new Date(value * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
}
