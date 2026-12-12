import type { Signals } from "@stellar-identity/sdk/browser";
import {
  computeScore,
  explainScore,
  formatAge,
  formatTimestamp,
  isStale,
  signalAgeSeconds,
  DEFAULT_MAX_SIGNAL_AGE_SECONDS,
} from "../src/lib/reputation";

const signals: Signals = {
  txVolume: 90,
  credentialCount: 100,
  governanceVotes: 0,
  accountAgeDays: 50,
  defiInteractions: 25,
  updatedAt: 1_796_321_172n,
  oracleCount: 2,
};

describe("score explanation", () => {
  it("reproduces the on-chain score from the recorded signals", () => {
    // (90*250 + 100*300 + 0*150 + 50*150 + 25*150) / 100 = 637
    expect(computeScore(signals)).toBe(637);
    const explanation = explainScore(637, signals);
    expect(explanation.computed).toBe(637);
    expect(explanation.matchesOnChain).toBe(true);
    expect(explanation.factors).toHaveLength(5);
  });

  it("flags a mismatch instead of hiding it", () => {
    expect(explainScore(700, signals).matchesOnChain).toBe(false);
  });

  it("clamps out-of-range signals before scoring", () => {
    const extreme = { ...signals, txVolume: 500, credentialCount: -5 };
    const explanation = explainScore(explainScore(0, extreme).computed, extreme);
    expect(explanation.factors[0].value).toBe(100);
    expect(explanation.factors[1].value).toBe(0);
    expect(explanation.computed).toBe(250 + 0 + 0 + 75 + 37);
  });
});

describe("freshness", () => {
  it("measures age from the update timestamp", () => {
    const now = Number(signals.updatedAt) * 1000 + 3_600_000;
    expect(signalAgeSeconds(signals.updatedAt, now)).toBe(3600);
    expect(formatAge(3600)).toBe("1 hour ago");
  });

  it("treats a zero timestamp as unknown", () => {
    expect(signalAgeSeconds(0n, Date.now())).toBe(0);
    expect(formatAge(0)).toBe("unknown");
  });

  it("uses a seven day default window", () => {
    expect(DEFAULT_MAX_SIGNAL_AGE_SECONDS).toBe(604_800);
    expect(isStale(604_800)).toBe(false);
    expect(isStale(604_801)).toBe(true);
  });

  it("formats timestamps in UTC", () => {
    expect(formatTimestamp(0)).toBe("not recorded");
    expect(formatTimestamp(1_796_321_172)).toMatch(/UTC$/);
  });
});
