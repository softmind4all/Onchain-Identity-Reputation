import test from "node:test";
import assert from "node:assert/strict";
import { buildReport, explain } from "../src/report.mjs";

const ADDRESS = "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK";
const ISSUER = "GBB72Z56H5B37KRFTXCOODKQNL6GQQT3TIF3QOXJMUDNBHD5KJ6EQHQQ";
const NOW = 1_800_000_000;

const SIGNALS = {
  txVolume: 40,
  credentialCount: 60,
  governanceVotes: 20,
  accountAgeDays: 80,
  defiInteractions: 10,
  updatedAt: BigInt(NOW - 60),
  oracleCount: 3,
};

function fakeClients({ dispute = null, credentials = {} } = {}) {
  return {
    aggregator: {
      profile: async () => ({
        hasSoulbound: true,
        reputationScore: 500,
        credentialCount: 2,
      }),
    },
    reputation: {
      score: async () => 500,
      signals: async () => SIGNALS,
      dispute: async () => dispute,
    },
    credentials: {
      has: async (_subject, type) => type in credentials,
      get: async (_subject, type) => credentials[type],
    },
  };
}

test("explain reproduces the protocol formula but keeps the contract score", async () => {
  const report = await buildReport({
    clients: fakeClients(),
    address: ADDRESS,
    now: () => NOW,
  });
  assert.equal(report.reputation.score, 500);
  assert.equal(report.reputation.explanation.computedFromSignals, 445);
  assert.equal(report.reputation.explanation.factors.length, 5);
});

test("explain clamps at 1000", () => {
  assert.equal(
    explain(
      {
        txVolume: 100,
        credentialCount: 100,
        governanceVotes: 100,
        accountAgeDays: 100,
        defiInteractions: 100,
      },
      999
    ).computedFromSignals,
    1000
  );
});

test("identity and quorum fields are passed through", async () => {
  const report = await buildReport({
    clients: fakeClients(),
    address: ADDRESS,
    now: () => NOW,
  });
  assert.deepEqual(report.identity, {
    hasSoulbound: true,
    reputationScore: 500,
    credentialCount: 2,
  });
  assert.equal(report.reputation.oracleCount, 3);
  assert.equal(report.reputation.signals.updatedAt, NOW - 60);
  assert.equal(report.generatedAt, NOW);
});

test("credential status distinguishes valid, expired and absent", async () => {
  const report = await buildReport({
    clients: fakeClients({
      credentials: {
        KYC: {
          issuer: ISSUER,
          issuedAt: BigInt(NOW - 1000),
          expiresAt: BigInt(NOW + 1000),
        },
        OLD: {
          issuer: ISSUER,
          issuedAt: BigInt(NOW - 1000),
          expiresAt: BigInt(NOW - 1),
        },
      },
    }),
    address: ADDRESS,
    credentialTypes: ["KYC", "OLD", "MISSING"],
    now: () => NOW,
  });
  assert.deepEqual(
    report.credentials.map(({ type, status }) => ({ type, status })),
    [
      { type: "KYC", status: "valid" },
      { type: "OLD", status: "expired" },
      { type: "MISSING", status: "absent" },
    ]
  );
  assert.equal(report.credentials[0].issuer, ISSUER);
});

test("expiresAt 0 means no expiry", async () => {
  const report = await buildReport({
    clients: fakeClients({
      credentials: {
        DAO: { issuer: ISSUER, issuedAt: 1n, expiresAt: 0n },
      },
    }),
    address: ADDRESS,
    credentialTypes: ["DAO"],
    now: () => NOW,
  });
  assert.equal(report.credentials[0].status, "valid");
});

test("an open dispute is surfaced and the disclaimer is present", async () => {
  const report = await buildReport({
    clients: fakeClients({
      dispute: { challenger: ISSUER, openedAt: BigInt(NOW - 10) },
    }),
    address: ADDRESS,
    now: () => NOW,
  });
  assert.equal(report.reputation.disputed, true);
  assert.deepEqual(report.reputation.dispute, {
    challenger: ISSUER,
    openedAt: NOW - 10,
  });
  assert.match(report.reputation.disclaimer, /not a guarantee/);
});
