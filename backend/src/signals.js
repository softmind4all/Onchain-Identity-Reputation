/**
 * Computes normalized reputation signals [0, 100] from raw Horizon data
 * with Sybil resistance, duplicate/self-transfer filtering, cost-weighting,
 * and diminishing returns.
 *
 * Scoring logic mirrors the on-chain weights (sum = 1000):
 *   credential_count  30% (300)
 *   tx_volume         25% (250)
 *   account_age_days  15% (150)
 *   governance_votes  15% (150)
 *   defi_interactions 15% (150)
 */

const ACCOUNT_AGE_CAP_DAYS = 365 * 2; // 2 years = max age score (100)
const TX_CAP = 500;
const DEFI_CAP = 200;
const CREDENTIAL_CAP = 10;
const GOV_CAP = 20;
const BASE_FEE_STROOPS = 100;

const DEFI_OP_TYPES = new Set([
  "invoke_host_function",
  "manage_sell_offer",
  "manage_buy_offer",
  "liquidity_pool_deposit",
]);

/**
 * Deduplicate transactions by id/hash and compute cost-weighted effective count.
 */
function analyzeTransactions(transactions) {
  const seenHashes = new Set();
  const hourBuckets = new Map();
  let duplicateTxCount = 0;
  let weightedSum = 0;
  let uniqueTxCount = 0;

  for (const tx of transactions) {
    const key = tx?.hash ?? tx?.id ?? null;
    if (key) {
      if (seenHashes.has(key)) {
        duplicateTxCount += 1;
        continue;
      }
      seenHashes.add(key);
    }
    uniqueTxCount += 1;

    // Cost-weight by fee paid (bounded [0.5, 2.0] so base-fee users aren't penalized)
    const fee = Number(tx?.fee_charged ?? BASE_FEE_STROOPS);
    const feeWeight = Number.isFinite(fee) && fee > 0
      ? Math.min(2.0, Math.max(0.5, fee / BASE_FEE_STROOPS))
      : 1.0;
    weightedSum += feeWeight;

    if (tx?.created_at) {
      const hourKey = String(tx.created_at).slice(0, 13);
      hourBuckets.set(hourKey, (hourBuckets.get(hourKey) ?? 0) + 1);
    }
  }

  // Burst / wash-spam detection: if any single hour has > 50 txs, apply a penalty
  let maxHourly = 0;
  for (const count of hourBuckets.values()) {
    if (count > maxHourly) maxHourly = count;
  }
  const burstPenalty = maxHourly > 50 ? 0.7 : 1.0;
  const dupPenalty =
    uniqueTxCount > 0 && duplicateTxCount > uniqueTxCount * 0.25 ? 0.8 : 1.0;
  const sybilPenalty = Math.min(burstPenalty, dupPenalty);

  return {
    uniqueTxCount,
    duplicateTxCount,
    sybilPenalty,
    effectiveTxCount: weightedSum * sybilPenalty,
  };
}

/**
 * Filter DeFi operations, discounting self-transfers and wash patterns.
 */
function analyzeOperations(operations) {
  let selfTransferOps = 0;
  let effectiveDefiCount = 0;

  for (const op of operations) {
    if (op?.from && op?.to && op.from === op.to) {
      selfTransferOps += 1;
      continue;
    }
    if (DEFI_OP_TYPES.has(op?.type)) {
      effectiveDefiCount += 1;
    }
  }

  return { selfTransferOps, effectiveDefiCount };
}

/**
 * Concave (square-root) diminishing returns normalization in [0, 100].
 * Rewards legitimate new users early while curbing linear spam farming.
 */
function diminishingNormalize(value, cap) {
  if (value <= 0) return 0;
  const ratio = Math.min(1, value / cap);
  return Math.min(100, Math.round(Math.sqrt(ratio) * 100));
}

function linearNormalize(value, cap) {
  return Math.min(100, Math.round((Math.max(0, value) / cap) * 100));
}

/**
 * @param {object} account - Horizon account object
 * @param {object[]} transactions - recent transactions
 * @param {object[]} operations - recent operations
 * @param {{ createdAt?: string|null, activeCredentials?: number, governanceVotes?: number }} [extra]
 */
export function computeSignals(account, transactions, operations, extra = {}) {
  const originTime = extra.createdAt ?? account?.last_modified_time ?? null;
  const ageMs = originTime ? Math.max(0, Date.now() - new Date(originTime).getTime()) : 0;
  const rawAgeDays = Math.floor(ageMs / 86_400_000);

  const txAnalysis = analyzeTransactions(transactions);
  const opAnalysis = analyzeOperations(operations);

  const txVolume = diminishingNormalize(txAnalysis.effectiveTxCount, TX_CAP);
  const defiInteractions = diminishingNormalize(
    opAnalysis.effectiveDefiCount * txAnalysis.sybilPenalty,
    DEFI_CAP
  );
  const accountAgeDays = linearNormalize(rawAgeDays, ACCOUNT_AGE_CAP_DAYS);
  const credentialCount = linearNormalize(extra.activeCredentials ?? 0, CREDENTIAL_CAP);
  const governanceVotes = linearNormalize(extra.governanceVotes ?? 0, GOV_CAP);

  const estimatedScore = Math.min(
    1000,
    Math.floor(
      (txVolume * 250 +
        credentialCount * 300 +
        governanceVotes * 150 +
        accountAgeDays * 150 +
        defiInteractions * 150) /
        100
    )
  );

  return {
    txVolume,
    credentialCount,
    governanceVotes,
    accountAgeDays,
    defiInteractions,
    estimatedScore,
    audit: {
      uniqueTxCount: txAnalysis.uniqueTxCount,
      duplicateTxCount: txAnalysis.duplicateTxCount,
      selfTransferOps: opAnalysis.selfTransferOps,
      sybilPenalty: txAnalysis.sybilPenalty,
      effectiveTxCount: Number(txAnalysis.effectiveTxCount.toFixed(2)),
      effectiveDefiCount: opAnalysis.effectiveDefiCount,
    },
  };
}
