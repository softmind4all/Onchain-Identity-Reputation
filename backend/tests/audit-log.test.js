import request from "supertest";
import { jest } from "@jest/globals";
import { createAuditLogger } from "../src/audit-log.js";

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
const horizon = await import("../src/horizon.js");
const soroban = await import("../src/soroban.js");

const ADDRESS = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const URL = `/signals/${ADDRESS}`;

describe("createAuditLogger", () => {
  it("emits one JSON record with timestamp and service", () => {
    const lines = [];
    const log = createAuditLogger({
      sink: (line) => lines.push(line),
      now: () => 1_700_000_000_000,
      service: "test-service",
    });

    log("oracle.submission.accepted", { address: ADDRESS, ledger: 3 });

    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]);
    expect(record).toEqual({
      ts: new Date(1_700_000_000_000).toISOString(),
      service: "test-service",
      event: "oracle.submission.accepted",
      address: ADDRESS,
      ledger: 3,
    });
  });

  it("never lets a broken sink fail the request", () => {
    const log = createAuditLogger({
      sink: () => {
        throw new Error("disk full");
      },
    });
    expect(() => log("event", { a: 1 })).not.toThrow();
  });
});

describe("oracle submission audit events", () => {
  const records = [];
  const audit = (event, fields) => records.push({ event, ...fields });

  function appWithAudit() {
    return createApp({ audit });
  }

  beforeEach(() => {
    records.length = 0;
    jest.clearAllMocks();
    horizon.fetchAccount.mockResolvedValue({ id: ADDRESS });
    horizon.fetchTransactions.mockResolvedValue([]);
    horizon.fetchOperations.mockResolvedValue([]);
    horizon.fetchFirstTransactionTime.mockResolvedValue(null);
    soroban.readCredentialCount.mockResolvedValue(0);
  });

  it("logs an accepted submission with the transaction hash", async () => {
    soroban.submitSignals.mockResolvedValue({ hash: "abc", ledger: 7 });
    const app = appWithAudit();

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("x-request-id", "req-123");

    expect(res.status).toBe(200);
    const accepted = records.find(
      (r) => r.event === "oracle.submission.accepted"
    );
    expect(accepted).toMatchObject({
      requestId: "req-123",
      address: ADDRESS,
      transactionHash: "abc",
      ledger: 7,
    });
    expect(typeof accepted.durationMs).toBe("number");
  });

  it("logs a failed submission with the error message", async () => {
    soroban.submitSignals.mockRejectedValue(new Error("tx failed"));
    const app = appWithAudit();

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key");

    expect(res.status).toBe(502);
    expect(records).toContainEqual(
      expect.objectContaining({
        event: "oracle.submission.failed",
        address: ADDRESS,
        error: "tx failed",
      })
    );
  });

  it("logs an account-not-found rejection", async () => {
    horizon.fetchAccount.mockResolvedValue(null);
    const app = appWithAudit();

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key");

    expect(res.status).toBe(404);
    expect(records).toContainEqual(
      expect.objectContaining({
        event: "oracle.submission.rejected",
        reason: "account_not_found",
      })
    );
  });

  it("logs an idempotent replay", async () => {
    soroban.submitSignals.mockResolvedValue({ hash: "abc", ledger: 7 });
    const app = appWithAudit();

    await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "k1");
    await request(app)
      .post(URL)
      .set("x-api-key", "oracle-test-key")
      .set("idempotency-key", "k1");

    expect(soroban.submitSignals).toHaveBeenCalledTimes(1);
    expect(records).toContainEqual(
      expect.objectContaining({ event: "idempotency.replayed" })
    );
  });
});
