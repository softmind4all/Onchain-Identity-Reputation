import { computeSignals, saturate, toSignal } from "../src/signals.js";

const SUBJECT = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const OTHER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const daysAgo = (days) =>
  new Date(Date.now() - 86_400_000 * days).toISOString();

const account = () => ({
  account_id: SUBJECT,
  last_modified_time: daysAgo(0),
});

const tx = (hash, { fee = 100, created_at = daysAgo(1), successful } = {}) => ({
  hash,
  fee_charged: String(fee),
  created_at,
  ...(successful === undefined ? {} : { successful }),
});

const payment = (amount, { from = OTHER, to = SUBJECT } = {}) => ({
  type: "payment",
  asset_type: "native",
  amount: String(amount),
  from,
  to,
});

const signalKeys = [
  "txVolume",
  "credentialCount",
  "governanceVotes",
  "accountAgeDays",
  "defiInteractions",
];

describe("computeSignals", () => {
  it("returns zeros for empty data and keeps the five contract keys", () => {
    const s = computeSignals(account(), [], [], null, 0);
    for (const key of signalKeys) expect(s[key]).toBe(0);
    expect(Object.keys(s).length).toBeGreaterThanOrEqual(5);
    expect(s.breakdown).toBeDefined();
    expect(s.diagnostics).toBeDefined();
  });

  it("ignores self-transfers instead of rewarding them", () => {
    const ops = new Array(1_000).fill(payment(1_000, { from: SUBJECT, to: SUBJECT }));
    const s = computeSignals(account(), [], ops, null, 0);
    expect(s.txVolume).toBe(0);
    expect(s.diagnostics.selfTransfersExcluded).toBe(1_000);
  });

  it("does not let 500 dust payments reach the cap", () => {
    const ops = new Array(500).fill(payment(0.000001));
    const s = computeSignals(account(), [], ops, null, 0);
    expect(s.txVolume).toBeLessThanOrEqual(1);
  });

  it("weights a single valuable payment above many dust payments", () => {
    const dust = computeSignals(account(), [], new Array(500).fill(payment(0.000001)), null, 0);
    const large = computeSignals(account(), [], [payment(5_000)], null, 0);
    expect(large.txVolume).toBeGreaterThanOrEqual(95);
    expect(large.txVolume).toBeGreaterThan(dust.txVolume);
  });

  it("counts only successful, unique transactions", () => {
    const transactions = [
      tx("a"),
      tx("a"), // duplicate
      tx("b", { successful: false }), // failed
      tx("c"),
    ];
    const s = computeSignals(account(), transactions, [], null, 0);
    expect(s.diagnostics.transactionsScored).toBe(2);
    expect(s.diagnostics.duplicatesDropped).toBe(1);
  });

  it("penalizes bursty activity relative to the same spend over time", () => {
    const burst = Array.from({ length: 100 }, (_, i) =>
      tx(`h${i}`, { fee: 10_000_000, created_at: daysAgo(1) })
    );
    const spread = Array.from({ length: 100 }, (_, i) =>
      tx(`h${i}`, { fee: 10_000_000, created_at: daysAgo(i + 1) })
    );
    const burstScore = computeSignals(account(), burst, [], null, 0);
    const spreadScore = computeSignals(account(), spread, [], null, 0);
    expect(burstScore.diagnostics.maxHourlyTransactions).toBe(100);
    expect(burstScore.diagnostics.activityPenalty).toBe(0.7);
    expect(burstScore.txVolume).toBeLessThan(spreadScore.txVolume);
  });

  it("counts distinct governance keys, not repeated writes", () => {
    const spam = new Array(500).fill({ type: "manage_data", name: "gov:1" });
    const s = computeSignals(account(), [], spam, null, 0);
    expect(s.governanceVotes).toBe(saturate(1, 10) | 0);
    expect(s.diagnostics.distinctGovernanceKeys).toEqual(["gov:1"]);
  });

  it("counts distinct DeFi venues, not repeated invocations", () => {
    const repeated = new Array(500).fill({
      type: "invoke_host_function",
      contract_id: "CAAA",
    });
    const distinct = Array.from({ length: 40 }, (_, i) => ({
      type: "invoke_host_function",
      contract_id: `C${i}`,
    }));
    const repeatedScore = computeSignals(account(), [], repeated, null, 0);
    const distinctScore = computeSignals(account(), [], distinct, null, 0);
    expect(repeatedScore.defiInteractions).toBe(toSignal(saturate(1, 20)));
    expect(distinctScore.defiInteractions).toBeGreaterThan(
      repeatedScore.defiInteractions
    );
  });

  it("deduplicates invocations that expose no contract id", () => {
    const bare = new Array(100).fill({ type: "invoke_host_function" });
    const s = computeSignals(account(), [], bare, null, 0);
    expect(s.diagnostics.distinctDefiKeys).toEqual(["contract:unknown"]);
  });

  it("applies diminishing returns to credentials", () => {
    const three = computeSignals(account(), [], [], null, 3).credentialCount;
    const hundred = computeSignals(account(), [], [], null, 100).credentialCount;
    expect(three).toBe(toSignal(saturate(3, 20)));
    expect(hundred).toBeGreaterThan(three);
    expect(hundred).toBeLessThan(100);
  });

  it("requires continuity for the full age score", () => {
    const ageOnly = computeSignals(account(), [], [], daysAgo(365), 0);
    const withActivity = computeSignals(
      account(),
      Array.from({ length: 12 }, (_, i) =>
        tx(`m${i}`, { created_at: daysAgo(30 * (i + 1)) })
      ),
      [],
      daysAgo(365),
      0
    );
    expect(ageOnly.accountAgeDays).toBe(20); // 50 * dormancy floor 0.4
    expect(withActivity.accountAgeDays).toBe(50);
  });
});

describe("scoring invariants", () => {
  it("maps the saturating curve monotonically into [0,100]", () => {
    const values = [0, 1, 10, 100, 250, 1_000, 10_000];
    const scores = values.map((v) => toSignal(saturate(v, 250)));
    for (const score of scores) {
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]).toBeGreaterThanOrEqual(scores[i - 1]);
    }
  });

  it("always returns integer signals in range for randomized input", () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let i = 0; i < 200; i++) {
      const ops = Array.from({ length: Math.floor(rand() * 50) }, () => {
        const kind = rand();
        if (kind < 0.4) return payment(rand() * 1000);
        if (kind < 0.7) return { type: "invoke_host_function", contract_id: `C${Math.floor(rand() * 5)}` };
        return { type: "manage_data", name: `gov:${Math.floor(rand() * 5)}` };
      });
      const transactions = Array.from({ length: Math.floor(rand() * 50) }, (_, j) =>
        tx(`t${i}-${j}`, { fee: Math.floor(rand() * 1e7) })
      );
      const s = computeSignals(account(), transactions, ops, daysAgo(rand() * 800), Math.floor(rand() * 200));
      for (const key of signalKeys) {
        expect(Number.isInteger(s[key])).toBe(true);
        expect(s[key]).toBeGreaterThanOrEqual(0);
        expect(s[key]).toBeLessThanOrEqual(100);
      }
    }
  });
});
