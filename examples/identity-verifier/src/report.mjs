/**
 * Verification report logic.
 *
 * Deliberately dependency-free: the CLI passes real SDK clients in, tests pass
 * fakes. This keeps the report shape testable without a network.
 */

/** Weights compiled into reputation-score ABI v3. */
export const SCORE_WEIGHTS = Object.freeze({
  txVolume: 250,
  credentialCount: 300,
  governanceVotes: 150,
  accountAgeDays: 150,
  defiInteractions: 150,
});

export const SCORE_VERSION = 3;

/**
 * Recompute the protocol score from its signals.
 *
 * The contract does a single integer division and clamps at 1000. Individual
 * per-signal points are shown for explanation only; the authoritative score is
 * always the value read from the contract.
 */
export function explain(signals, score) {
  const factors = Object.entries(SCORE_WEIGHTS).map(([signal, weight]) => ({
    signal,
    value: Number(signals?.[signal] ?? 0),
    weight,
    weighted: Number(signals?.[signal] ?? 0) * weight,
  }));
  const weightedSum = factors.reduce((sum, f) => sum + f.weighted, 0);
  return {
    score,
    scoreVersion: SCORE_VERSION,
    computedFromSignals: Math.min(1000, Math.floor(weightedSum / 100)),
    factors,
  };
}

/** Default freshness window when the contract does not expose one. */
export const DEFAULT_MAX_SIGNAL_AGE_SECONDS = 7 * 24 * 60 * 60;

/**
 * Read a method that newer source defines but deployed bytecode may not.
 *
 * The Testnet reputation contract predates disputes and signal ageing, so
 * those calls fail with `Error(WasmVm, MissingValue)`. Report them as
 * unavailable (`null`) instead of failing the whole verification.
 */
async function optional(promise) {
  try {
    return await promise;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // `undefined` is the "unsupported method" sentinel; `null` is a real
    // "no dispute" answer from a contract that supports disputes.
    if (/MissingValue|Missing value/i.test(message)) return undefined;
    throw error;
  }
}

/**
 * Build a verification report for `address`.
 *
 * `clients` must provide `aggregator.profile`, `reputation.score`,
 * `reputation.signals`, `reputation.dispute`, `credentials.has` and
 * `credentials.get`. `clients.discover` is optional and returns credential
 * types seen in recent contract events. Reads are sequential per credential
 * so a failure names the exact credential type.
 */
export async function buildReport({
  clients,
  address,
  credentialTypes = [],
  now = () => Math.floor(Date.now() / 1000),
}) {
  const [profile, score, signals, dispute] = await Promise.all([
    clients.aggregator.profile(address),
    clients.reputation.score(address),
    clients.reputation.signals(address),
    optional(clients.reputation.dispute(address)),
  ]);

  const discovered = clients.discover ? await clients.discover(address) : [];
  const types = [...new Set([...credentialTypes, ...discovered.map((d) => d.credentialType)])];

  const credentials = [];
  for (const type of types) {
    if (!(await clients.credentials.has(address, type))) {
      credentials.push({ type, status: "absent" });
      continue;
    }
    const credential = await clients.credentials.get(address, type);
    const expiresAt = Number(credential.expiresAt);
    const expired = expiresAt !== 0 && expiresAt <= now();
    credentials.push({
      type,
      status: expired ? "expired" : "valid",
      issuer: credential.issuer,
      issuedAt: Number(credential.issuedAt),
      expiresAt,
    });
  }

  const updatedAt = Number(signals.updatedAt);
  const ageSeconds = updatedAt > 0 ? Math.max(0, now() - updatedAt) : 0;
  const maxSignalAgeSeconds = DEFAULT_MAX_SIGNAL_AGE_SECONDS;

  return {
    address,
    generatedAt: now(),
    identity: {
      hasSoulbound: profile.hasSoulbound,
      reputationScore: profile.reputationScore,
      credentialCount: profile.credentialCount,
    },
    credentials,
    discoveredTypes: discovered.map((d) => d.credentialType),
    reputation: {
      score,
      // `null` means the deployed contract cannot answer, not "not disputed".
      disputed: dispute === undefined ? null : dispute !== null,
      dispute: dispute
        ? { challenger: dispute.challenger, openedAt: Number(dispute.openedAt) }
        : null,
      oracleCount: signals.oracleCount,
      signalAgeSeconds: ageSeconds,
      stale: ageSeconds > maxSignalAgeSeconds,
      maxSignalAgeSeconds,
      signals: {
        txVolume: signals.txVolume,
        credentialCount: signals.credentialCount,
        governanceVotes: signals.governanceVotes,
        accountAgeDays: signals.accountAgeDays,
        defiInteractions: signals.defiInteractions,
        updatedAt: Number(signals.updatedAt),
      },
      explanation: explain(signals, score),
      disclaimer:
        "Reputation reflects observed on-chain signals and is not a guarantee of trustworthiness or creditworthiness.",
    },
  };
}
