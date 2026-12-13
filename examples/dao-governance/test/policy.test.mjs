import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GOVERNANCE_POLICY,
  evaluateVotingEligibility,
  explainScore,
  signalAgeSeconds,
} from "../src/policy.mjs";
import { MOCK_PROPOSALS, findProposal } from "../src/proposals.mjs";

const NOW = 1_800_000_000;
const PROPOSAL = {
  id: "MOCK-TEST",
  mock: true,
  title: "MOCK: test proposal",
  opensAt: NOW - 60,
  closesAt: NOW + 600,
  requiredCredential: "DAO",
  minScore: 400,
};

function goodInput(overrides = {}) {
  return {
    address: "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
    profile: { hasSoulbound: true, reputationScore: 700, credentialCount: 1 },
    credentials: [
      { type: "DAO", status: "valid", expiresAt: NOW + 86_400 },
      { type: "KYC", status: "valid", expiresAt: 0 },
    ],
    reputation: {
      score: 700,
      disputed: false,
      signals: {
        txVolume: 70,
        credentialCount: 100,
        governanceVotes: 60,
        accountAgeDays: 40,
        defiInteractions: 20,
        updatedAt: NOW - 60,
        oracleCount: 3,
      },
      oracleCount: 3,
      minOracles: 2,
      maxSignalAgeSeconds: null,
    },
    proposal: PROPOSAL,
    nowSeconds: NOW,
    ...overrides,
  };
}

test("eligible when identity, credential, score, freshness, quorum and window pass", () => {
  const result = evaluateVotingEligibility(goodInput());
  assert.equal(result.eligible, true);
  assert.equal(result.voteWeight, 1);
  assert.equal(result.proposal.mock, true);
  assert.equal(
    result.checks.find((check) => check.id === "proposal-window").ok,
    true
  );
});

test("rejects a wallet without a soulbound identity", () => {
  const result = evaluateVotingEligibility(
    goodInput({ profile: { hasSoulbound: false, reputationScore: 700 } })
  );
  assert.equal(result.eligible, false);
  assert.equal(result.voteWeight, 0);
});

test("rejects a missing DAO credential", () => {
  const result = evaluateVotingEligibility(
    goodInput({ credentials: [{ type: "KYC", status: "valid", expiresAt: 0 }] })
  );
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "credential:DAO").ok, false);
});

test("rejects an expired credential", () => {
  const result = evaluateVotingEligibility(
    goodInput({
      credentials: [{ type: "DAO", status: "expired", expiresAt: NOW - 1 }],
    })
  );
  assert.equal(result.eligible, false);
});

test("rejects a score below the proposal threshold", () => {
  const input = goodInput();
  input.reputation.score = 500;
  input.proposal = { ...PROPOSAL, minScore: 600 };
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "score").ok, false);
});

test("rejects stale signals", () => {
  const input = goodInput();
  input.reputation.signals.updatedAt = NOW - 8 * 24 * 60 * 60;
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "freshness").ok, false);
});

test("rejects an open dispute", () => {
  const input = goodInput();
  input.reputation.disputed = true;
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "dispute").ok, false);
});

test("allows a vote when dispute status is unavailable, with a warning", () => {
  const input = goodInput();
  input.reputation.disputed = null;
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, true);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.reputation.disputed, null);
});

test("rejects a vote outside the proposal window", () => {
  const input = goodInput();
  input.nowSeconds = PROPOSAL.closesAt + 1;
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, false);
  assert.equal(
    result.checks.find((c) => c.id === "proposal-window").ok,
    false
  );
});

test("rejects a failed oracle quorum", () => {
  const input = goodInput();
  input.reputation.oracleCount = 1;
  const result = evaluateVotingEligibility(input);
  assert.equal(result.eligible, false);
  assert.equal(result.checks.find((c) => c.id === "quorum").ok, false);
});

test("the default policy is explicit and documented", () => {
  assert.equal(DEFAULT_GOVERNANCE_POLICY.requireKnownDisputeStatus, false);
  assert.deepEqual(DEFAULT_GOVERNANCE_POLICY.requiredCredentials, ["DAO"]);
});

test("mock proposals are labelled and resolvable", () => {
  assert.ok(MOCK_PROPOSALS.length >= 2);
  for (const proposal of MOCK_PROPOSALS) assert.equal(proposal.mock, true);
  assert.equal(findProposal(MOCK_PROPOSALS[0].id).id, MOCK_PROPOSALS[0].id);
  assert.equal(findProposal("does-not-exist"), null);
});

test("explains the score with the published weights", () => {
  const signals = {
    txVolume: 90,
    credentialCount: 100,
    governanceVotes: 0,
    accountAgeDays: 50,
    defiInteractions: 25,
  };
  assert.equal(explainScore(signals, 637).computedFromSignals, 637);
  assert.equal(signalAgeSeconds(0, NOW), null);
});
