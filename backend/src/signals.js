/**
 * Computes normalized reputation signals [0, 100] from raw Horizon data.
 * These values are submitted to the reputation-score Soroban contract.
 *
 * Scoring logic mirrors the on-chain weights:
 *   credential_count  30%
 *   tx_volume         25%
 *   account_age_days  15%
 *   governance_votes  15%
 *   defi_interactions 15%
 *
 * Signal normalization:
 *   tx_volume         min(transactions, 500) / 500 * 100
 *   credential_count  min(credentials, 100) / 100 * 100
 *   governance_votes  min(vote operations, 100) / 100 * 100
 *   account_age_days  min(days since first tx, 730) / 730 * 100
 *   defi_interactions min(defi operations, 200) / 200 * 100
 */

const ACCOUNT_AGE_CAP_DAYS = 365 * 2; // 2 years = max age score
const TX_CAP = 500;
const CREDENTIAL_CAP = 100;
const GOVERNANCE_CAP = 100;
const DEFI_CAP = 200;

const DEFI_OPERATION_TYPES = new Set([
  "invoke_host_function",
  "manage_sell_offer",
  "manage_buy_offer",
  "liquidity_pool_deposit",
]);

/**
 * Governance activity proxy: Soroban-era governance votes are commonly
 * recorded as `manage_data` operations with a `gov`/`vote` key prefix. This is
 * a proxy, not a canonical governance index; it is documented as such.
 */
function isGovernanceOperation(op) {
  if (op.type !== "manage_data") return false;
  const name = String(op.name ?? "").toLowerCase();
  return name.startsWith("gov") || name.startsWith("vote");
}

/**
 * @param {object} account - Horizon account object
 * @param {object[]} transactions - recent transactions
 * @param {object[]} operations - recent operations
 * @param {string|null} firstTransactionTime - ISO timestamp of first tx
 * @param {number} credentialCount - on-chain credential count
 * @returns {{ txVolume: number, credentialCount: number, governanceVotes: number, accountAgeDays: number, defiInteractions: number }}
 */
export function computeSignals(
  account,
  transactions,
  operations,
  firstTransactionTime = null,
  credentialCount = 0
) {
  const accountAgeDays = firstTransactionTime
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(firstTransactionTime).getTime()) /
            86_400_000
        )
      )
    : 0;

  const defiOps = operations.filter((op) =>
    DEFI_OPERATION_TYPES.has(op.type)
  );
  const governanceOps = operations.filter(isGovernanceOperation);

  return {
    txVolume: normalize(transactions.length, TX_CAP),
    credentialCount: normalize(credentialCount, CREDENTIAL_CAP),
    governanceVotes: normalize(governanceOps.length, GOVERNANCE_CAP),
    accountAgeDays: normalize(accountAgeDays, ACCOUNT_AGE_CAP_DAYS),
    defiInteractions: normalize(defiOps.length, DEFI_CAP),
  };
}

export function normalize(value, cap) {
  return Math.max(
    0,
    Math.min(100, Math.round((value / cap) * 100))
  );
}
