import { computeSignals } from "../src/signals.js";

const account = (daysAgo) => ({
  last_modified_time: new Date(Date.now() - 86_400_000 * daysAgo).toISOString(),
});

describe("computeSignals", () => {
  it("returns zeros for empty data", () => {
    const s = computeSignals(account(0), [], []);
    expect(s.txVolume).toBe(0);
    expect(s.defiInteractions).toBe(0);
    expect(s.estimatedScore).toBe(0);
    expect(s.audit.sybilPenalty).toBe(1);
  });

  it("caps txVolume at 100 and applies diminishing returns", () => {
    const txs = new Array(600).fill({});
    const s = computeSignals(account(30), txs, []);
    expect(s.txVolume).toBe(100);

    // 50 txs out of 500 with sqrt curve: round(sqrt(50/500) * 100) = 32
    const fifty = new Array(50).fill({});
    const s50 = computeSignals(account(30), fifty, []);
    expect(s50.txVolume).toBe(32);
  });

  it("deduplicates identical tx hashes and penalizes duplicate spam", () => {
    const txs = Array.from({ length: 10 }, (_, i) => ({
      hash: i < 5 ? "dup_hash" : `unique_${i}`,
      fee_charged: "100",
    }));
    const s = computeSignals(account(30), txs, []);
    expect(s.audit.uniqueTxCount).toBe(6);
    expect(s.audit.duplicateTxCount).toBe(4);
    expect(s.audit.sybilPenalty).toBe(0.8);
  });

  it("counts only non-self-transfer DeFi operation types", () => {
    const ops = [
      { type: "invoke_host_function" },
      { type: "payment" },
      { type: "manage_sell_offer" },
      { type: "invoke_host_function", from: "GA", to: "GA" }, // self-transfer ignored
    ];
    const s = computeSignals(account(30), [], ops);
    expect(s.audit.selfTransferOps).toBe(1);
    expect(s.audit.effectiveDefiCount).toBe(2);
    // round(sqrt(2/200) * 100) = 10
    expect(s.defiInteractions).toBe(10);
  });

  it("prefers createdAt over last_modified_time for account age", () => {
    const createdAt = new Date(Date.now() - 86_400_000 * 365).toISOString();
    const s = computeSignals(account(0), [], [], { createdAt });
    expect(s.accountAgeDays).toBe(50);
  });

  it("computes estimatedScore within [0, 1000]", () => {
    const createdAt = new Date(Date.now() - 86_400_000 * 730).toISOString();
    const txs = new Array(500).fill({});
    const ops = new Array(200).fill({ type: "invoke_host_function" });
    const s = computeSignals(account(0), txs, ops, {
      createdAt,
      activeCredentials: 10,
      governanceVotes: 20,
    });
    expect(s.estimatedScore).toBe(1000);
  });
});
