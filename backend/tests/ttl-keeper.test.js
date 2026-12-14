import { describe, expect, test } from "@jest/globals";
import { mapLimit, parseIndex, runKeeper } from "../src/ttl-keeper.js";

const ALICE = "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK";
const BOB = "GBB72Z56H5B37KRFTXCOODKQNL6GQQT3TIF3QOXJMUDNBHD5KJ6EQHQQ";

describe("parseIndex", () => {
  test("accepts subjects and credentials and drops duplicates", () => {
    const index = parseIndex({
      subjects: [ALICE, ALICE, BOB],
      credentials: [
        { subject: ALICE, type: "kyc" },
        { subject: ALICE, type: "kyc" },
        { subject: BOB, type: "dao" },
      ],
    });

    expect(index.subjects).toEqual([ALICE, BOB]);
    expect(index.credentials).toEqual([
      { subject: ALICE, credentialType: "kyc" },
      { subject: BOB, credentialType: "dao" },
    ]);
  });

  test("defaults missing sections to empty arrays", () => {
    expect(parseIndex({})).toEqual({ subjects: [], credentials: [] });
  });

  test.each([
    [null, /must be a JSON object/],
    [[], /must be a JSON object/],
    [{ subjects: "nope" }, /subjects must be an array/],
    [{ subjects: ["not-an-address"] }, /valid Stellar account address/],
    [{ credentials: [{}] }, /credentials\[0\]\.subject/],
    [{ credentials: [{ subject: ALICE }] }, /credentials\[0\]\.type/],
    [{ credentials: [{ subject: ALICE, type: "" }] }, /non-empty string/],
  ])("rejects invalid input %p", (raw, message) => {
    expect(() => parseIndex(raw)).toThrow(message);
  });
});

describe("mapLimit", () => {
  test("preserves order and never exceeds the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5, 6, 7];

    const results = await mapLimit(items, 3, async (item) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return item * 2;
    });

    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
  });

  test("rejects a non-positive limit", async () => {
    await expect(mapLimit([1], 0, async () => {})).rejects.toThrow(
      /concurrency must be a positive integer/
    );
  });
});

const SIGNER = { publicKey: () => ALICE, signTransaction: async (xdr) => xdr };

function recordingClients(overrides = {}) {
  const calls = [];
  const record = (name) => async (...args) => {
    calls.push([name, ...args]);
    return { hash: `tx-${calls.length}`, ledger: 1 };
  };
  const clients = {
    reputation: { extendTtl: record("reputation.extendTtl") },
    credentials: { extendTtl: record("credentials.extendTtl") },
    token: { extendTtl: record("token.extendTtl") },
    aggregator: { extendTtl: record("aggregator.extendTtl") },
    ...overrides,
  };
  return { calls, clients };
}

describe("runKeeper", () => {
  test("submits a TTL extension for every configured contract and subject", async () => {
    const { calls, clients } = recordingClients();
    const index = parseIndex({ subjects: [ALICE] });

    const summary = await runKeeper({ index, clients, signer: SIGNER });

    expect(summary.checked).toBe(4);
    expect(summary.failures).toEqual([]);
    expect(summary.results.map((result) => result.transactionHash)).toEqual([
      "tx-1",
      "tx-2",
      "tx-3",
      "tx-4",
    ]);
    expect(calls.map(([name]) => name).sort()).toEqual([
      "aggregator.extendTtl",
      "credentials.extendTtl",
      "reputation.extendTtl",
      "token.extendTtl",
    ]);
    for (const call of calls) {
      expect(call[1]).toBe(SIGNER);
      expect(call[2]).toBe(ALICE);
    }
  });

  test("submits one transaction per indexed credential key", async () => {
    const { calls, clients } = recordingClients();
    const index = parseIndex({
      credentials: [{ subject: ALICE, type: "kyc" }],
    });

    await runKeeper({ index, clients, signer: SIGNER });

    expect(calls).toEqual([["credentials.extendTtl", SIGNER, ALICE, "kyc"]]);
  });

  test("skips contracts that are not configured", async () => {
    const { calls, clients } = recordingClients();
    const index = parseIndex({ subjects: [ALICE] });

    await runKeeper({
      index,
      clients: { credentials: clients.credentials },
      signer: SIGNER,
    });

    expect(calls).toEqual([["credentials.extendTtl", SIGNER, ALICE]]);
  });

  test("collects failures instead of aborting the run", async () => {
    const { calls, clients } = recordingClients({
      reputation: {
        extendTtl: async () => {
          throw new Error("entry archived, restore required");
        },
      },
    });
    const index = parseIndex({ subjects: [ALICE, BOB] });
    const logs = [];

    const summary = await runKeeper({
      index,
      clients,
      signer: SIGNER,
      log: (line) => logs.push(line),
    });

    expect(summary.checked).toBe(8);
    expect(summary.failures).toHaveLength(2);
    expect(summary.failures[0]).toMatchObject({
      contract: "reputationScore",
      probe: "score",
      ok: false,
      error: "entry archived, restore required",
    });
    // The other three probes still ran for both subjects.
    expect(calls).toHaveLength(6);
    expect(logs[0]).toMatch(/touched 8 entries, 2 failed/);
    expect(logs[1]).toMatch(/FAILED reputationScore\.score/);
  });

  test("requires a signer so it cannot fall back to simulation", async () => {
    const { clients } = recordingClients();
    const index = parseIndex({ subjects: [ALICE] });
    await expect(runKeeper({ index, clients })).rejects.toThrow(
      /signer is required/
    );
  });

  test("rejects a run with no configured clients", async () => {
    const index = parseIndex({ subjects: [ALICE] });
    await expect(
      runKeeper({ index, clients: {}, signer: SIGNER })
    ).rejects.toThrow(/no contract clients configured/);
  });

  test("rejects a run with an empty index", async () => {
    const { clients } = recordingClients();
    await expect(
      runKeeper({ index: parseIndex({}), clients, signer: SIGNER })
    ).rejects.toThrow(/contains no subjects or credentials/);
  });
});
