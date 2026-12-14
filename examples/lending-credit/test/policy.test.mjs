import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LENDING_POLICY,
  evaluateLending,
  explainScore,
  signalAgeSeconds,
} from "../src/policy.mjs";

const NOW = 1_800_000_000;

function goodInput(overrides = {}) {
  return {
    address: "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
    profile: { hasSoulbound: true, reputationScore: 720, credentialCount: 1 },
    credentials: [
      { type: "KYC", status: "valid", expiresAt: NOW + 86_400 },
    ],
    reputation: {
      score: 720,
      disputed: false,
      signals: {
        txVolume: 80,
        credentialCount: 100,
        governanceVotes: 40,
        accountAgeDays: 60,
        defiInteractions: 30,
        updatedAt: NOW - 60,
        oracleCount: 3,
      },
      oracleCount: 3,
      minOracles: 2,
      maxSignalAgeSeconds: null,
    },
    nowSeconds: NOW,
    ...overrides,
  };
}

test("eligible when identity, credential, score, freshness and quorum pass", () => {
  const result = evaluateLending(goodInput());
  assert.equal(result.eligible, true);
  assert.deepEqual(
    result.checks.map((check) => check.id),
    ["identity", "credential:KYC", "score", "freshness", "quorum", "dispute"]
  );
});

test("rejects a missing soulbound identity", () => {
  const result = evaluateLending(
    goodInput({ profile: { hasSoulbound: false, reputationScore: 720 } })
  );
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "identity").ok, false);
});

test("rejects an expired credential", () => {
  const result = evaluateLending(
    goodInput({
      credentials: [{ type: "KYC", status: "expired", expiresAt: NOW - 1 }],
    })
  );
  assert.equal(result.eligible, false);
  assert.match(
    result.checks.find((c) => c.id === "credential:KYC").detail,
    /expired/
  );
});

test("rejects a revoked or absent credential", () => {
  const result = evaluateLending(
    goodInput({ credentials: [{ type: "KYC", status: "absent" }] })
  );
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "credential:KYC").ok, false);
});

test("rejects a credential whose issuer is suspended", () => {
  const result = evaluateLending(
    goodInput({
      credentials: [
        {
          type: "KYC",
          status: "issuer_suspended",
          issuerSuspended: true,
          expiresAt: NOW + 86_400,
        },
      ],
    })
  );
  assert.equal(result.eligible, false);
  const check = result.checks.find((c) => c.id === "credential:KYC");
  assert.equal(check.ok, false);
  assert.match(check.detail, /issuer suspended/);
});

test("rejects an unrecognized credential status instead of assuming valid", () => {
  const result = evaluateLending(
    goodInput({
      credentials: [{ type: "KYC", status: "unknown", expiresAt: 0 }],
    })
  );
  assert.equal(result.eligible, false);
  assert.match(
    result.checks.find((c) => c.id === "credential:KYC").detail,
    /unrecognized status/
  );
});

test("rejects a score below the policy threshold", () => {
  const result = evaluateLending(
    goodInput({
      reputation: {
        score: 499,
        disputed: false,
        signals: { ...goodInput().reputation.signals, updatedAt: NOW - 60 },
        oracleCount: 3,
        minOracles: 2,
      },
    })
  );
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "score").ok, false);
});

test("rejects stale oracle signals", () => {
  const input = goodInput();
  input.reputation.signals.updatedAt = NOW - 8 * 24 * 60 * 60;
  const result = evaluateLending(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "freshness").ok, false);
});

test("rejects an open dispute", () => {
  const input = goodInput();
  input.reputation.disputed = true;
  const result = evaluateLending(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "dispute").ok, false);
});

test("treats an unreadable dispute status as unknown, not as safe", () => {
  const input = goodInput();
  input.reputation.disputed = null;
  const strict = evaluateLending(input);
  assert.equal(strict.eligible, false);
  assert.match(strict.checks.find((c) => c.id === "dispute").detail, /unknown/);
  assert.equal(strict.warnings.length, 1);

  const relaxed = evaluateLending({
    ...input,
    policy: {
      ...DEFAULT_LENDING_POLICY,
      requireKnownDisputeStatus: false,
    },
  });
  assert.equal(relaxed.eligible, true);
  assert.equal(relaxed.warnings.length, 1);
});

test("rejects a failed oracle quorum", () => {
  const input = goodInput();
  input.reputation.oracleCount = 1;
  input.reputation.signals.oracleCount = 1;
  const result = evaluateLending(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "quorum").ok, false);
});

test("handles a missing submission timestamp as stale", () => {
  const input = goodInput();
  input.reputation.signals.updatedAt = 0;
  assert.equal(signalAgeSeconds(0, NOW), null);
  assert.equal(evaluateLending(input).eligible, false);
});

test("explains the score with the published weights", () => {
  const signals = {
    txVolume: 90,
    credentialCount: 100,
    governanceVotes: 0,
    accountAgeDays: 50,
    defiInteractions: 25,
  };
  const explanation = explainScore(signals, 637);
  assert.equal(explanation.computedFromSignals, 637);
  assert.equal(explanation.weightedSum, 63750);
  assert.equal(
    explanation.factors.reduce((sum, factor) => sum + factor.points, 0),
    637
  );
});
