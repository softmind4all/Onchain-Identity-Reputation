/**
 * Illustrative DAO voting eligibility policy.
 *
 * The identity and reputation reads are real protocol reads. The governance
 * proposal is a labelled mock; this project does not implement a DAO.
 *
 * The decision is transparent: every check is returned with its result and
 * reason, so a member can see exactly why a wallet may or may not vote.
 */

export const SCORE_WEIGHTS = Object.freeze({
  txVolume: 250,
  credentialCount: 300,
  governanceVotes: 150,
  accountAgeDays: 150,
  defiInteractions: 150,
});

export const DEFAULT_MAX_SIGNAL_AGE_SECONDS = 7 * 24 * 60 * 60;

export const DEFAULT_GOVERNANCE_POLICY = Object.freeze({
  minScore: 400,
  requiredCredentials: ["DAO"],
  maxSignalAgeSeconds: DEFAULT_MAX_SIGNAL_AGE_SECONDS,
  minOracleQuorum: 2,
  /**
   * A DAO vote is lower risk than a loan, so an unreadable dispute status is
   * reported as a warning instead of a hard block. The result still says
   * `disputed: null`; it never claims the wallet is clear.
   */
  requireKnownDisputeStatus: false,
});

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

export function signalAgeSeconds(updatedAt, nowSeconds) {
  const value = Number(updatedAt);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.max(0, nowSeconds - value);
}

function credentialCheck(type, credentials, nowSeconds) {
  const credential = credentials.find((item) => item.type === type);
  if (!credential || credential.status === "absent") {
    return { id: `credential:${type}`, ok: false, detail: "absent or revoked" };
  }
  if (credential.status === "expired") {
    return { id: `credential:${type}`, ok: false, detail: "expired" };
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
 * Evaluate a member for a proposal.
 *
 * `policy` can be overridden per proposal, which is how the example shows a
 * stricter threshold on a second proposal.
 */
export function evaluateVotingEligibility({
  address,
  profile,
  credentials = [],
  reputation,
  proposal = null,
  nowSeconds = Math.floor(Date.now() / 1000),
  policy = DEFAULT_GOVERNANCE_POLICY,
}) {
  const effective = proposal
    ? {
        ...policy,
        minScore: Math.max(policy.minScore, proposal.minScore ?? 0),
        requiredCredentials: [
          ...new Set([
            ...policy.requiredCredentials,
            ...(proposal.requiredCredential
              ? [proposal.requiredCredential]
              : []),
          ]),
        ],
      }
    : { ...policy };

  const checks = [];
  const warnings = [];

  checks.push({
    id: "identity",
    ok: Boolean(profile?.hasSoulbound),
    detail: profile?.hasSoulbound
      ? "soulbound identity token present"
      : "no soulbound identity token",
  });

  for (const type of effective.requiredCredentials) {
    checks.push(credentialCheck(type, credentials, nowSeconds));
  }

  const score = Number(reputation?.score ?? 0);
  checks.push({
    id: "score",
    ok: Number.isFinite(score) && score >= effective.minScore,
    detail: `score ${score} (minimum ${effective.minScore})`,
  });

  const ageSeconds = signalAgeSeconds(reputation?.signals?.updatedAt, nowSeconds);
  checks.push({
    id: "freshness",
    ok: ageSeconds !== null && ageSeconds <= effective.maxSignalAgeSeconds,
    detail:
      ageSeconds === null
        ? "no oracle submission timestamp"
        : `${ageSeconds}s old (maximum ${effective.maxSignalAgeSeconds}s)`,
  });

  const oracleCount = Number(reputation?.oracleCount ?? 0);
  const minOracles = Number(
    reputation?.minOracles ?? effective.minOracleQuorum
  );
  checks.push({
    id: "quorum",
    ok: oracleCount >= Math.max(minOracles, effective.minOracleQuorum),
    detail: `${oracleCount} submissions (minimum ${Math.max(
      minOracles,
      effective.minOracleQuorum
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
      ok: true,
      detail: "dispute status unavailable; treated as a warning for a DAO vote",
    });
    warnings.push(
      "Dispute status is unavailable on the deployed contract. This vote is allowed because the policy treats an unknown status as a warning, not as a clear result."
    );
  } else {
    checks.push({ id: "dispute", ok: true, detail: "no open dispute" });
  }

  if (proposal) {
    const open =
      nowSeconds >= proposal.opensAt && nowSeconds <= proposal.closesAt;
    checks.push({
      id: "proposal-window",
      ok: open,
      detail: open
        ? "proposal is open"
        : `proposal is outside ${proposal.opensAt}-${proposal.closesAt}`,
    });
  }

  const eligible = checks.every((check) => check.ok);

  return {
    address,
    eligible,
    voteWeight: eligible ? 1 : 0,
    checkedAt: nowSeconds,
    checks,
    warnings,
    proposal: proposal ? { ...proposal, mock: true } : null,
    reputation: {
      score,
      disputed: reputation?.disputed ?? null,
      signalAgeSeconds: ageSeconds,
      oracleCount,
      minOracles,
      explanation: explainScore(reputation?.signals, score),
    },
    policy: effective,
    disclaimer:
      "Voting eligibility is an illustrative governance policy over on-chain evidence. The proposal is a mock; this project does not implement DAO governance.",
  };
}
