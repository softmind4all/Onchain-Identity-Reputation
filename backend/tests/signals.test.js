import { computeSignals } from "../src/signals.js";

const daysAgo = (days) =>
  new Date(Date.now() - 86_400_000 * days).toISOString();

const account = (daysAgoValue) => ({
  last_modified_time: daysAgo(daysAgoValue),
});

describe("computeSignals", () => {
  it("returns zeros for empty data", () => {
    const s = computeSignals(account(0), [], [], null, 0);
    expect(s.txVolume).toBe(0);
    expect(s.credentialCount).toBe(0);
    expect(s.governanceVotes).toBe(0);
    expect(s.accountAgeDays).toBe(0);
    expect(s.defiInteractions).toBe(0);
  });

  it("caps txVolume at 100", () => {
    const txs = new Array(600).fill({});
    const s = computeSignals(account(30), txs, [], null, 0);
    expect(s.txVolume).toBe(100);
  });

  it("normalizes credential count", () => {
    const s = computeSignals(account(30), [], [], null, 50);
    expect(s.credentialCount).toBe(50);
    const capped = computeSignals(account(30), [], [], null, 1_000);
    expect(capped.credentialCount).toBe(100);
  });

  it("normalizes account age from the first transaction", () => {
    const s = computeSignals(
      account(0),
      [],
      [],
      daysAgo(365),
      0
    );
    expect(s.accountAgeDays).toBe(50);
  });

  it("counts only DeFi operation types", () => {
    const ops = [
      { type: "invoke_host_function" },
      { type: "payment" }, // not DeFi
      { type: "manage_sell_offer" },
    ];
    const s = computeSignals(account(30), [], ops, null, 0);
    expect(s.defiInteractions).toBe(1); // 2/200 * 100 = 1
  });

  it("counts governance operations by data-key prefix", () => {
    const ops = [
      { type: "manage_data", name: "gov:proposal-1" },
      { type: "manage_data", name: "vote:1" },
      { type: "manage_data", name: "unrelated" },
    ];
    const s = computeSignals(account(30), [], ops, null, 0);
    expect(s.governanceVotes).toBe(2);
  });
});
