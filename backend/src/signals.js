/**
 * Computes normalized reputation signals [0, 100] from raw Horizon data.
 * These values are submitted to the reputation-score Soroban contract.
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

const DEFI_OP_TYPES = new Set([
  "invoke_host_function",
  "manage_sell_offer",
  "manage_buy_offer",
  "liquidity_pool_deposit",
]);

/**
 * @param {object} account - Horizon account object
 * @param {object[]} transactions - recent transactions
 * @param {object[]} operations - recent operations
 * @param {{ createdAt?: string|null, activeCredentials?: number, governanceVotes?: number }} [extra]
 * @returns {{
 *   txVolume: number,
 *   credentialCount: number,
 *   governanceVotes: number,
 *   accountAgeDays: number,
 *   defiInteractions: number,
 *   estimatedScore: number,
 * }}
 */
export function computeSignals(account, transactions, operations, extra = {}) {
  const originTime = extra.createdAt ?? account?.last_modified_time ?? null;
  const ageMs = originTime ? Math.max(0, Date.now() - new Date(originTime).getTime()) : 0;
  const rawAgeDays = Math.floor(ageMs / 86_400_000);

  const txVolume = normalize(Math.min(transactions.length, TX_CAP), TX_CAP);
  const defiOps = operations.filter((op) => DEFI_OP_TYPES.has(op.type));
  const defiInteractions = normalize(defiOps.length, DEFI_CAP);
  const accountAgeDays = normalize(rawAgeDays, ACCOUNT_AGE_CAP_DAYS);
  const credentialCount = normalize(extra.activeCredentials ?? 0, CREDENTIAL_CAP);
  const governanceVotes = normalize(extra.governanceVotes ?? 0, GOV_CAP);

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
  };
}

function normalize(value, cap) {
  return Math.min(100, Math.round((Math.max(0, value) / cap) * 100));
}
