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
  });

  it("caps txVolume at 100", () => {
    const txs = new Array(600).fill({});
    const s = computeSignals(account(30), txs, []);
    expect(s.txVolume).toBe(100);
  });

  it("counts only DeFi operation types", () => {
    const ops = [
      { type: "invoke_host_function" },
      { type: "payment" },
      { type: "manage_sell_offer" },
    ];
    const s = computeSignals(account(30), [], ops);
    expect(s.defiInteractions).toBe(1);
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
