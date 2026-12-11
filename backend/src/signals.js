/**
 * Computes normalized reputation signals [0, 100] from raw Horizon data.
 * These values are submitted to the reputation-score Soroban contract.
 *
 * Scoring v3 — cost-weighted and diminishing (see docs/scoring-model.md).
 *
 * Design goals:
 *   - Count-based grinding must not max a signal. Activity is weighted by the
 *     economic value moved (XLM) or by distinct counterparties, not by the
 *     number of requests.
 *   - Diminishing returns: every metric maps through the saturating curve
 *     f(x) = 100 * x / (x + k), which is monotonic and bounded by 100.
 *   - Self-generated activity is removed: failed transactions, duplicate
 *     transaction hashes, and self-transfers are dropped before scoring.
 *   - Wash/burst patterns reduce the activity components.
 *   - Every score is explainable: `breakdown` reports the raw inputs and the
 *     formula, and `diagnostics` reports what was excluded and why.
 *
 * On-chain weights remain unchanged (sum = 1000):
 *   credential_count  30%
 *   tx_volume         25%
 *   account_age_days  15%
 *   governance_votes  15%
 *   defi_interactions 15%
 */

// Saturating-curve half-points. f(k) = 50 for every signal below.
const TX_VALUE_K_XLM = 250; // 250 XLM of non-self value moved = 50
const CREDENTIAL_K = 20; // 20 active credentials = 50
const GOVERNANCE_K = 10; // 10 distinct governance keys = 50
const DEFI_K = 20; // 20 distinct protocols/venues = 50
const ACCOUNT_AGE_CAP_DAYS = 365 * 2; // 2 years = max age score
const AGE_DORMANCY_FLOOR = 0.4; // age alone counts at most 40% without continuity
const CONTINUITY_MONTHS_FOR_FULL = 12;

// Anti-wash thresholds, applied to the scored activity components.
const BURST_HOURLY_TX_THRESHOLD = 50;
const BURST_PENALTY = 0.7;
const DUPLICATE_RATIO_THRESHOLD = 0.25;
const DUPLICATE_PENALTY = 0.8;

const BASE_FEE_XLM = 0.00001; // 100 stroops

const DEFI_OPERATION_TYPES = new Set([
  "invoke_host_function",
  "manage_sell_offer",
  "manage_buy_offer",
  "liquidity_pool_deposit",
]);

/**
 * Monotonic saturating curve: 0 -> 0, k -> 50, approaching 100.
 * Used instead of a linear cap so marginal activity earns less and less.
 */
export function saturate(value, k) {
  const x = Number(value);
  if (!Number.isFinite(x) || x <= 0) return 0;
  return (100 * x) / (x + k);
}

/** Round and clamp to the on-chain signal domain [0, 100]. */
export function toSignal(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Governance activity proxy: Soroban-era governance votes are commonly
 * recorded as `manage_data` operations with a `gov`/`vote` key prefix. This is
 * a proxy, not a canonical governance index; it is documented as such.
 * Only *distinct* keys count, so replaying `gov:1` cannot inflate the signal.
 */
function governanceKey(op) {
  if (op.type !== "manage_data") return null;
  const name = String(op.name ?? "").toLowerCase();
  if (!name.startsWith("gov") && !name.startsWith("vote")) return null;
  return name;
}

/**
 * Stable identifier for a DeFi interaction. Repeated calls into the same
 * contract or the same offer venue count once, so a loop of cheap invocations
 * cannot buy DeFi depth.
 */
function defiKey(op) {
  if (!DEFI_OPERATION_TYPES.has(op?.type)) return null;
  if (op.type === "invoke_host_function") {
    const contractId =
      op.contract_id ??
      op.contract ??
      op.parameters?.find?.((p) => p?.type === "Address" || p?.value)?.value;
    return `contract:${contractId ?? "unknown"}`;
  }
  if (op.type === "liquidity_pool_deposit") {
    return `lp:${op.liquidity_pool_id ?? "unknown"}`;
  }
  return `offer:${op.selling_asset_code ?? "native"}/${
    op.buying_asset_code ?? "native"
  }`;
}

function isNativePayment(op) {
  return op?.type === "payment" && (op.asset_type ?? "native") === "native";
}

function nativeAmount(op) {
  const amount = Number(op?.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function isSelfTransfer(op, subject) {
  if (!op?.from || !op?.to) return false;
  if (op.from === op.to) return true;
  // An account paying itself (directly or via an intermediate hop it also
  // controls) is indistinguishable from a self-transfer when both sides are
  // the subject. Treat subject -> subject as self-dealing.
  return Boolean(subject) && op.from === subject && op.to === subject;
}

/** Deduplicate by hash and drop failed transactions. */
function scoredTransactions(transactions) {
  const seen = new Set();
  const kept = [];
  let duplicatesDropped = 0;

  for (const tx of transactions ?? []) {
    const key = tx?.hash ?? tx?.id ?? null;
    if (key) {
      if (seen.has(key)) {
        duplicatesDropped += 1;
        continue;
      }
      seen.add(key);
    }
    if (tx?.successful === false) continue;
    kept.push(tx);
  }
  return { kept, duplicatesDropped };
}

function countActiveMonths(transactions) {
  const months = new Set();
  for (const tx of transactions) {
    if (!tx?.created_at) continue;
    const month = String(tx.created_at).slice(0, 7); // YYYY-MM
    months.add(month);
  }
  return months.size;
}

function maxHourlyTransactions(transactions) {
  const buckets = new Map();
  for (const tx of transactions) {
    if (!tx?.created_at) continue;
    const hour = String(tx.created_at).slice(0, 13); // YYYY-MM-DDTHH
    buckets.set(hour, (buckets.get(hour) ?? 0) + 1);
  }
  let max = 0;
  for (const count of buckets.values()) if (count > max) max = count;
  return max;
}

/**
 * Compute the five contract signals plus an explainable breakdown.
 *
 * @param {object} account - Horizon account object (may include `account_id`)
 * @param {object[]} transactions - recent transactions
 * @param {object[]} operations - recent operations
 * @param {string|null} firstTransactionTime - ISO timestamp of first tx
 * @param {number} credentialCount - on-chain active credential count
 * @returns {{
 *   txVolume: number, credentialCount: number, governanceVotes: number,
 *   accountAgeDays: number, defiInteractions: number,
 *   breakdown: object, diagnostics: object
 * }}
 */
export function computeSignals(
  account,
  transactions = [],
  operations = [],
  firstTransactionTime = null,
  credentialCount = 0
) {
  const subject = account?.account_id ?? null;
  const { kept, duplicatesDropped } = scoredTransactions(transactions);

  // --- Economic throughput -------------------------------------------------
  // Sum non-self native payments by value moved, plus the fees actually paid
  // (a cheap spam transaction costs almost nothing, so it barely moves this).
  let paymentsXlm = 0;
  let selfTransfersExcluded = 0;
  for (const op of operations ?? []) {
    if (!isNativePayment(op)) continue;
    if (isSelfTransfer(op, subject)) {
      selfTransfersExcluded += 1;
      continue;
    }
    paymentsXlm += nativeAmount(op);
  }

  const feesXlm = kept.reduce((sum, tx) => {
    const fee = Number(tx?.fee_charged);
    return sum + (Number.isFinite(fee) && fee > 0 ? fee / 1e7 : 0);
  }, 0);
  const valueMovedXlm = paymentsXlm + feesXlm;

  // --- Distinct DeFi and governance participation --------------------------
  const defiKeys = new Set();
  const governanceKeys = new Set();
  for (const op of operations ?? []) {
    const dKey = defiKey(op);
    if (dKey) defiKeys.add(dKey);
    const gKey = governanceKey(op);
    if (gKey) governanceKeys.add(gKey);
  }

  // --- Wash / burst penalty ------------------------------------------------
  const hourlyBurst = maxHourlyTransactions(kept);
  const duplicateRatio =
    kept.length + duplicatesDropped > 0
      ? duplicatesDropped / (kept.length + duplicatesDropped)
      : 0;
  let activityPenalty = 1;
  const penalties = [];
  if (hourlyBurst > BURST_HOURLY_TX_THRESHOLD) {
    activityPenalty *= BURST_PENALTY;
    penalties.push(`burst>${BURST_HOURLY_TX_THRESHOLD}/h`);
  }
  if (duplicateRatio > DUPLICATE_RATIO_THRESHOLD) {
    activityPenalty *= DUPLICATE_PENALTY;
    penalties.push(`duplicate-ratio>${DUPLICATE_RATIO_THRESHOLD}`);
  }

  // --- Account age with continuity ----------------------------------------
  const accountAgeDays = firstTransactionTime
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(firstTransactionTime).getTime()) / 86_400_000
        )
      )
    : 0;
  const activeMonths = countActiveMonths(kept);
  const continuity = Math.min(
    1,
    activeMonths / CONTINUITY_MONTHS_FOR_FULL
  );
  const ageFactor =
    AGE_DORMANCY_FLOOR + (1 - AGE_DORMANCY_FLOOR) * continuity;
  const ageScore = toSignal(
    (Math.min(accountAgeDays, ACCOUNT_AGE_CAP_DAYS) /
      ACCOUNT_AGE_CAP_DAYS) *
      100 *
      ageFactor
  );

  const txScore = toSignal(saturate(valueMovedXlm, TX_VALUE_K_XLM) * activityPenalty);
  const defiScore = toSignal(
    saturate(defiKeys.size, DEFI_K) * activityPenalty
  );
  const governanceScore = toSignal(saturate(governanceKeys.size, GOVERNANCE_K));
  const credentialScore = toSignal(saturate(credentialCount, CREDENTIAL_K));

  return {
    txVolume: txScore,
    credentialCount: credentialScore,
    governanceVotes: governanceScore,
    accountAgeDays: ageScore,
    defiInteractions: defiScore,
    breakdown: {
      txVolume: {
        raw: round(valueMovedXlm, 7),
        unit: "XLM (non-self payments + fees)",
        formula: `100 * x / (x + ${TX_VALUE_K_XLM}), scaled by ${activityPenalty}`,
        score: txScore,
      },
      credentialCount: {
        raw: credentialCount,
        unit: "active credentials",
        formula: `100 * x / (x + ${CREDENTIAL_K})`,
        score: credentialScore,
      },
      governanceVotes: {
        raw: governanceKeys.size,
        unit: "distinct governance keys",
        formula: `100 * x / (x + ${GOVERNANCE_K})`,
        score: governanceScore,
      },
      accountAgeDays: {
        raw: accountAgeDays,
        unit: "days",
        formula: `min(age, ${ACCOUNT_AGE_CAP_DAYS}) / ${ACCOUNT_AGE_CAP_DAYS} * 100 * (${AGE_DORMANCY_FLOOR} + ${
          1 - AGE_DORMANCY_FLOOR
        } * continuity)`,
        continuityMonths: activeMonths,
        score: ageScore,
      },
      defiInteractions: {
        raw: defiKeys.size,
        unit: "distinct protocols/venues",
        formula: `100 * x / (x + ${DEFI_K}), scaled by ${activityPenalty}`,
        score: defiScore,
      },
    },
    diagnostics: {
      transactionsScored: kept.length,
      duplicatesDropped,
      selfTransfersExcluded,
      nativePaymentsXlm: round(paymentsXlm, 7),
      feesXlm: round(feesXlm, 7),
      maxHourlyTransactions: hourlyBurst,
      activityPenalty,
      penalties,
      distinctDefiKeys: [...defiKeys].sort(),
      distinctGovernanceKeys: [...governanceKeys].sort(),
      activeMonths,
      baseFeeXlm: BASE_FEE_XLM,
    },
  };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
