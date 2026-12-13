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
process.env.ADMIN_API_KEY = "admin-test-key";

const { app, createApp } = await import("../src/app.js");
const horizon = await import("../src/horizon.js");
const soroban = await import("../src/soroban.js");

const VALID_ADDRESS =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const daysAgo = (days) =>
  new Date(Date.now() - 86_400_000 * days).toISOString();

beforeEach(() => {
  jest.clearAllMocks();
  horizon.fetchFirstTransactionTime.mockResolvedValue(daysAgo(100));
  soroban.readCredentialCount.mockResolvedValue(0);
});

describe("GET /health", () => {
  it("returns ok and readiness flags", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.oracleSubmission).toBe(false);
    expect(res.body.issuerManagement).toBe(false);
    expect(res.body.idempotencyStore).toBe("memory");
  });

  it("reports the configured shared idempotency store", async () => {
    const shared = createApp({
      audit: () => {},
      idempotencyStoreKind: "redis",
    });
    const res = await request(shared).get("/health");
    expect(res.body.idempotencyStore).toBe("redis");
  });
});

describe("response headers", () => {
  it("sets baseline security headers and no CORS allowlist", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("CORS allowlist", () => {
  const ORIGIN = "https://onchain-identity-app.vercel.app";

  afterEach(() => {
    delete process.env.CORS_ALLOWED_ORIGINS;
  });

  it("allows only the configured origin and answers its preflight", async () => {
    process.env.CORS_ALLOWED_ORIGINS = `${ORIGIN}, https://example.org`;
    const appWithCors = createApp();

    const allowed = await request(appWithCors)
      .get("/health")
      .set("Origin", ORIGIN);
    expect(allowed.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(allowed.headers.vary).toBe("Origin");
    expect(allowed.headers["cross-origin-resource-policy"]).toBe("cross-origin");

    const preflight = await request(appWithCors)
      .options("/v1/reputation/" + VALID_ADDRESS)
      .set("Origin", ORIGIN);
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-methods"]).toBe(
      "GET, HEAD, OPTIONS",
    );

    const denied = await request(appWithCors)
      .get("/health")
      .set("Origin", "https://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    expect(denied.headers["cross-origin-resource-policy"]).toBe("same-origin");
  });

  it("ignores a wildcard and an empty list", async () => {
    process.env.CORS_ALLOWED_ORIGINS = "*,";
    const appWithWildcard = createApp();
    const res = await request(appWithWildcard)
      .get("/health")
      .set("Origin", ORIGIN);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("GET /signals/:address", () => {
  it("returns 400 for invalid address", async () => {
    const res = await request(app).get("/signals/notanaddress");
    expect(res.status).toBe(400);
  });

  it("returns 404 when account not found", async () => {
    horizon.fetchAccount.mockResolvedValue(null);
    horizon.fetchTransactions.mockResolvedValue([]);
    horizon.fetchOperations.mockResolvedValue([]);
    const res = await request(app).get(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(404);
  });

  it("returns all five signals for a valid account", async () => {
    horizon.fetchAccount.mockResolvedValue({
      last_modified_time: daysAgo(100),
    });
    horizon.fetchTransactions.mockResolvedValue(new Array(50).fill({}));
    horizon.fetchOperations.mockResolvedValue([
      { type: "invoke_host_function" },
      { type: "payment" },
      { type: "manage_data", name: "gov:1" },
    ]);
    soroban.readCredentialCount.mockResolvedValue(3);

    const res = await request(app).get(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body.address).toBe(VALID_ADDRESS);
    // Cost-weighted v3: empty transactions carry no value or fees.
    expect(res.body.signals.txVolume).toBe(0);
    expect(res.body.signals.credentialCount).toBe(13); // 3 / (3 + 20)
    expect(res.body.signals.governanceVotes).toBe(9); // 1 / (1 + 10)
    expect(res.body.signals.defiInteractions).toBe(5); // 1 / (1 + 20)
    expect(res.body.signals.accountAgeDays).toBeGreaterThan(0);
    expect(res.body.breakdown.txVolume.formula).toContain("100 * x");
    expect(res.body.diagnostics.transactionsScored).toBe(50);
    expect(soroban.readCredentialCount).toHaveBeenCalledWith(
      VALID_ADDRESS
    );
  });

  it("returns 502 when the on-chain credential read fails", async () => {
    horizon.fetchAccount.mockResolvedValue({
      last_modified_time: daysAgo(10),
    });
    horizon.fetchTransactions.mockResolvedValue([]);
    horizon.fetchOperations.mockResolvedValue([]);
    soroban.readCredentialCount.mockRejectedValue(
      new Error("rpc unavailable")
    );
    const res = await request(app).get(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(502);
  });
});

describe("POST /signals/:address", () => {
  it("rejects a missing API key", async () => {
    const res = await request(app).post(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(401);
  });

  it("rejects short, long, and same-length wrong API keys", async () => {
    // Regression: the comparison must not throw on a length mismatch and must
    // reject keys that share a prefix with the real key.
    const attempts = [
      "oracle",
      "oracle-test-key-extra",
      "oracle-test-keX",
    ];
    for (const key of attempts) {
      const res = await request(app)
        .post(`/signals/${VALID_ADDRESS}`)
        .set("x-api-key", key);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "unauthorized" });
    }
  });

  it("submits signals with a valid API key", async () => {
    horizon.fetchAccount.mockResolvedValue({
      last_modified_time: daysAgo(100),
    });
    horizon.fetchTransactions.mockResolvedValue(new Array(50).fill({}));
    horizon.fetchOperations.mockResolvedValue([
      { type: "invoke_host_function" },
    ]);
    soroban.submitSignals.mockResolvedValue({
      hash: "abc123",
      ledger: 42,
    });

    const res = await request(app)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "oracle-test-key");

    expect(res.status).toBe(200);
    expect(res.body.transactionHash).toBe("abc123");
    expect(res.body.signals.txVolume).toBe(0);
    expect(res.body.breakdown).toBeDefined();
    expect(soroban.submitSignals).toHaveBeenCalledTimes(1);
    // Only the five numeric signals are signed into the contract call.
    expect(Object.keys(soroban.submitSignals.mock.calls[0][1]).sort()).toEqual([
      "accountAgeDays",
      "credentialCount",
      "defiInteractions",
      "governanceVotes",
      "txVolume",
    ]);
  });

  it("reports a submission failure as 502 and raises an alert", async () => {
    horizon.fetchAccount.mockResolvedValue({
      last_modified_time: daysAgo(100),
    });
    horizon.fetchTransactions.mockResolvedValue([]);
    horizon.fetchOperations.mockResolvedValue([]);
    soroban.submitSignals.mockRejectedValue(new Error("tx failed"));
    const alert = jest.fn();
    const alertedApp = createApp({ audit: () => {}, alert });

    const res = await request(alertedApp)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "oracle-test-key");
    expect(res.status).toBe(502);

    await new Promise((resolve) => setImmediate(resolve));
    expect(alert).toHaveBeenCalledWith(
      "oracle_submission_failed",
      expect.objectContaining({ severity: "critical" })
    );
  });
});

describe("API key rotation", () => {
  afterEach(() => {
    delete process.env.ORACLE_API_KEY_PREVIOUS;
  });

  it("accepts the previous key during a rotation window", async () => {
    process.env.ORACLE_API_KEY_PREVIOUS = "oracle-old-key";
    horizon.fetchAccount.mockResolvedValue({ last_modified_time: daysAgo(1) });
    horizon.fetchTransactions.mockResolvedValue([]);
    horizon.fetchOperations.mockResolvedValue([]);
    soroban.submitSignals.mockResolvedValue({ hash: "rotated", ledger: 1 });

    const res = await request(app)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "oracle-old-key");
    expect(res.status).toBe(200);
    expect(res.body.transactionHash).toBe("rotated");
  });

  it("still rejects a key that matches neither value", async () => {
    process.env.ORACLE_API_KEY_PREVIOUS = "oracle-old-key";
    const res = await request(app)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "oracle-wrong-key");
    expect(res.status).toBe(401);
  });
});

describe("admin issuer and oracle management", () => {
  it("rejects issuer updates without the admin key", async () => {
    const res = await request(app)
      .post("/issuers")
      .send({ issuer: VALID_ADDRESS });
    expect(res.status).toBe(401);
  });

  it("adds and removes an issuer with the admin key", async () => {
    soroban.addIssuer.mockResolvedValue({ hash: "issuer-tx" });
    soroban.removeIssuer.mockResolvedValue({ hash: "remove-tx" });

    const add = await request(app)
      .post("/issuers")
      .set("x-api-key", "admin-test-key")
      .send({ issuer: VALID_ADDRESS });
    expect(add.status).toBe(201);
    expect(add.body.transactionHash).toBe("issuer-tx");

    const remove = await request(app)
      .delete(`/issuers/${VALID_ADDRESS}`)
      .set("x-api-key", "admin-test-key");
    expect(remove.status).toBe(200);
    expect(remove.body.transactionHash).toBe("remove-tx");
  });

  it("validates the issuer address", async () => {
    const res = await request(app)
      .post("/issuers")
      .set("x-api-key", "admin-test-key")
      .send({ issuer: "nope" });
    expect(res.status).toBe(400);
  });

  it("adds an oracle with the admin key", async () => {
    soroban.addOracle.mockResolvedValue({ hash: "oracle-tx" });
    const res = await request(app)
      .post("/oracles")
      .set("x-api-key", "admin-test-key")
      .send({ oracle: VALID_ADDRESS });
    expect(res.status).toBe(201);
    expect(res.body.transactionHash).toBe("oracle-tx");
  });
});
