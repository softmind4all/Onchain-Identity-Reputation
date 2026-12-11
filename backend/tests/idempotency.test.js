import request from "supertest";
import { jest } from "@jest/globals";

jest.unstable_mockModule("../src/horizon.js", () => ({
  fetchAccount: jest.fn(),
  fetchTransactions: jest.fn(),
  fetchOperations: jest.fn(),
  fetchFirstTransactionTime: jest.fn(),
}));

jest.unstable_mockModule("../src/soroban.js", () => ({
  readCredentialCount: jest.fn(),
  submitSignals: jest.fn(),
  addIssuer: jest.fn(),
  removeIssuer: jest.fn(),
  addOracle: jest.fn(),
  removeOracle: jest.fn(),
}));

process.env.ORACLE_API_KEY = "oracle-test-key";

const { createApp } = await import("../src/app.js");
const {
  createIdempotency,
  MemoryIdempotencyStore,
} = await import("../src/idempotency.js");
const horizon = await import("../src/horizon.js");
const soroban = await import("../src/soroban.js");

const ADDRESS = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const URL = `/signals/${ADDRESS}`;
const noopAudit = () => {};

function makeApp() {
  return createApp({ audit: noopAudit });
}

beforeEach(() => {
  jest.clearAllMocks();
  horizon.fetchAccount.mockResolvedValue({ id: ADDRESS });
  horizon.fetchTransactions.mockResolvedValue([]);
  horizon.fetchOperations.mockResolvedValue([]);
  horizon.fetchFirstTransactionTime.mockResolvedValue(null);
  soroban.readCredentialCount.mockResolvedValue(0);
  soroban.submitSignals.mockResolvedValue({ hash: "tx-1", ledger: 10 });
});

describe("oracle submission idempotency", () => {
  it("replays the stored response for a repeated key without submitting again", async () => {
    const app = makeApp();

    const first = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "submit-1");
    const second = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "submit-1");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(second.body).toEqual(first.body);
    expect(soroban.submitSignals).toHaveBeenCalledTimes(1);
  });

  it("treats different keys as independent requests", async () => {
    const app = makeApp();

    await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "a");
    await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "b");

    expect(soroban.submitSignals).toHaveBeenCalledTimes(2);
  });

  it("does not cache submissions when no key is supplied", async () => {
    const app = makeApp();

    await request(app).post(URL).set("x-api-key", "oracle-test-key");
    await request(app).post(URL).set("x-api-key", "oracle-test-key");

    expect(soroban.submitSignals).toHaveBeenCalledTimes(2);
  });

  it("does not cache a 502, so a transient failure can be retried", async () => {
    const app = makeApp();
    soroban.submitSignals
      .mockRejectedValueOnce(new Error("rpc unavailable"))
      .mockResolvedValueOnce({ hash: "tx-2", ledger: 11 });

    const failed = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "retry-me");
    const retried = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "retry-me");

    expect(failed.status).toBe(502);
    expect(retried.status).toBe(200);
    expect(retried.body.transactionHash).toBe("tx-2");
    expect(soroban.submitSignals).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid (blank) idempotency key", async () => {
    const app = makeApp();

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "   ");

    expect(res.status).toBe(400);
    expect(soroban.submitSignals).not.toHaveBeenCalled();
  });

  it("returns 409 while the same key is still in flight", async () => {
    const app = makeApp();
    let release;
    soroban.submitSignals.mockImplementationOnce(
      () => new Promise((resolve) => {
        release = () => resolve({ hash: "tx-slow", ledger: 12 });
      })
    );

    const first = request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "same-key")
      .then((res) => res);

    // Let the first request reach submitSignals and claim the key.
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "same-key");

    expect(second.status).toBe(409);

    release();
    const firstRes = await first;
    expect(firstRes.status).toBe(200);
    expect(soroban.submitSignals).toHaveBeenCalledTimes(1);
  });

  it("expires a stored result after the TTL", async () => {
    const clock = { now: 1_000 };
    const store = new MemoryIdempotencyStore({
      now: () => clock.now,
      ttlMs: 1_000,
    });
    const run = createIdempotency({ store });
    const res = {
      headers: {},
      headersSent: false,
      set(key, value) {
        this.headers[key] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        this.headersSent = true;
        return this;
      },
    };
    const req = {
      method: "POST",
      baseUrl: "",
      path: "/signals/G...",
      header: (name) => (name === "idempotency-key" ? "ttl" : undefined),
    };
    // trim() is used on the header value; strings have it, so the fake is fine.

    await run(req, res, async () => ({ status: 200, body: { ok: true } }));
    expect(res.body).toEqual({ ok: true });

    clock.now += 1_001;
    const replayed = { ...res, headers: {}, headersSent: false };
    let called = false;
    await run(req, replayed, async () => {
      called = true;
      return { status: 200, body: { ok: "fresh" } };
    });
    expect(called).toBe(true);
    expect(replayed.body).toEqual({ ok: "fresh" });
  });
});
