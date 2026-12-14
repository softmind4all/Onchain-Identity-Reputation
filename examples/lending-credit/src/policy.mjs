/**
 * Illustrative lending eligibility policy.
 *
 * This is example policy code for an integrating lender. It is NOT protocol
 * logic and it does NOT promise creditworthiness. The lender owns the policy,
 * the thresholds and the legal decision. The protocol only supplies evidence.
 *
 * The policy is deliberately conservative:
 *   - identity must be anchored by a soulbound token
 *   - every required credential must exist, not be expired, and not come from
 *     a suspended issuer
 *   - the reputation score must meet the threshold
 *   - oracle signals must be fresh
 *   - the oracle quorum must be met
 *   - an open dispute blocks the application
 *   - an unreadable dispute status blocks the application by default, because
 *     "the contract cannot answer" is not the same as "not disputed"
 *
 * A score of 0 is ambiguous on chain: it can mean a real zero, a failed quorum
 * or a frozen dispute. The checks below separate those cases instead of
 * guessing.
 */

export const SCORE_WEIGHTS = Object.freeze({
  txVolume: 250,
  credentialCount: 300,
  governanceVotes: 150,
  accountAgeDays: 150,
  defiInteractions: 150,
});

/** Default freshness window when the contract does not expose one. */
export const DEFAULT_MAX_SIGNAL_AGE_SECONDS = 7 * 24 * 60 * 60;

export const DEFAULT_LENDING_POLICY = Object.freeze({
  minScore: 500,
  requiredCredentials: ["KYC"],
  maxSignalAgeSeconds: DEFAULT_MAX_SIGNAL_AGE_SECONDS,
  minOracleQuorum: 2,
  requireKnownDisputeStatus: true,
});

/**
 * Explain the on-chain score. The authoritative value is always the score the
 * contract returned; the recomputation is shown so a reviewer can check it.
 */
export function explainScore(signals, score) {
  const factors = Object.entries(SCORE_WEIGHTS).map(([signal, weight]) => {
    const value = Number(signals?.[signal] ?? 0);
    return { signal, value, weight, points: Math.floor((value * weight) / 100) };
  });
  const weightedSum = factors.reduce(
    (sum, factor) => sum + factor.value * factor.weight,
    0
  );
  return {
    score,
    computedFromSignals: Math.min(1000, Math.floor(weightedSum / 100)),
    weightedSum,
    factors,
  };
}

/** Age of the newest oracle submission, in seconds. */
export function signalAgeSeconds(updatedAt, nowSeconds) {
  const value = Number(updatedAt);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.max(0, nowSeconds - value);
}

function credentialCheck(type, credentials, nowSeconds) {
  const credential = credentials.find((item) => item.type === type);
  if (!credential) {
    return { id: `credential:${type}`, ok: false, detail: "not supplied" };
  }
  if (credential.status === "absent") {
    return { id: `credential:${type}`, ok: false, detail: "absent or revoked" };
  }
  if (credential.status === "issuer_suspended") {
    return {
      id: `credential:${type}`,
      ok: false,
      detail: "issuer suspended",
    };
  }
  if (credential.issuerSuspended === true) {
    return {
      id: `credential:${type}`,
      ok: false,
      detail: "issuer suspended",
    };
  }
  if (credential.status === "expired") {
    return { id: `credential:${type}`, ok: false, detail: "expired" };
  }
  if (credential.status !== "valid") {
    return {
      id: `credential:${type}`,
      ok: false,
      detail: `unrecognized status: ${String(credential.status)}`,
    };
  }
  const expiresAt = Number(credential.expiresAt ?? 0);
  if (expiresAt !== 0 && expiresAt <= nowSeconds) {
    return { id: `credential:${type}`, ok: false, detail: "expired" };
  }
  return {
    id: `credential:${type}`,
    ok: true,
    detail: expiresAt === 0 ? "valid, no expiry" : `valid until ${expiresAt}`,
  };
}

/**
 * Evaluate one application.
 *
 * `profile`    from IdentityAggregatorClient.profile
 * `credentials` [{ type, status: "valid"|"expired"|"issuer_suspended"|"absent",
 *                 expiresAt, issuerSuspended }]
 * `reputation` { score, disputed, dispute, signals, oracleCount, minOracles,
 *                maxSignalAgeSeconds }
 */
export function evaluateLending({
  address,
  profile,
  credentials = [],
  reputation,
  nowSeconds = Math.floor(Date.now() / 1000),
  policy = DEFAULT_LENDING_POLICY,
}) {
  const checks = [];
  const warnings = [];

  checks.push({
    id: "identity",
    ok: Boolean(profile?.hasSoulbound),
    detail: profile?.hasSoulbound
      ? "soulbound identity token present"
      : "no soulbound identity token",
  });

  for (const type of policy.requiredCredentials) {
    checks.push(credentialCheck(type, credentials, nowSeconds));
  }

  const score = Number(reputation?.score ?? 0);
  checks.push({
    id: "score",
    ok: Number.isFinite(score) && score >= policy.minScore,
    detail: `score ${score} (minimum ${policy.minScore})`,
  });

  const ageSeconds = signalAgeSeconds(reputation?.signals?.updatedAt, nowSeconds);
  checks.push({
    id: "freshness",
    ok: ageSeconds !== null && ageSeconds <= policy.maxSignalAgeSeconds,
    detail:
      ageSeconds === null
        ? "no oracle submission timestamp"
        : `${ageSeconds}s old (maximum ${policy.maxSignalAgeSeconds}s)`,
  });

  const oracleCount = Number(reputation?.oracleCount ?? 0);
  const minOracles = Number(
    reputation?.minOracles ?? policy.minOracleQuorum
  );
  checks.push({
    id: "quorum",
    ok: oracleCount >= Math.max(minOracles, policy.minOracleQuorum),
    detail: `${oracleCount} submissions (minimum ${Math.max(
      minOracles,
      policy.minOracleQuorum
    )})`,
  });

  if (reputation?.disputed === true) {
    checks.push({
      id: "dispute",
      ok: false,
      detail: "an open dispute freezes this score",
    });
  } else if (reputation?.disputed === null || reputation?.disputed === undefined) {
    checks.push({
      id: "dispute",
      ok: policy.requireKnownDisputeStatus === false,
      detail:
        "the deployed contract cannot report dispute status; treat as unknown",
    });
    warnings.push(
      "Dispute status is unavailable on this contract. The policy blocks by default; set requireKnownDisputeStatus=false only with a documented compensating control."
    );
  } else {
    checks.push({ id: "dispute", ok: true, detail: "no open dispute" });
  }

  const eligible = checks.every((check) => check.ok);
  const maxAge = Number(reputation?.maxSignalAgeSeconds ?? 0);

  return {
    address,
    eligible,
    checkedAt: nowSeconds,
    checks,
    warnings,
    reputation: {
      score,
      disputed: reputation?.disputed ?? null,
      signalAgeSeconds: ageSeconds,
      maxSignalAgeSeconds: maxAge > 0 ? maxAge : policy.maxSignalAgeSeconds,
      oracleCount,
      minOracles,
      explanation: explainScore(reputation?.signals, score),
    },
    policy: { ...policy },
    disclaimer:
      "This eligibility decision is an illustrative policy over on-chain evidence. It is not a credit rating and is not a guarantee of repayment.",
  };
}
