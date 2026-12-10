import request from "supertest";
import { jest } from "@jest/globals";

jest.unstable_mockModule("../src/horizon.js", () => ({
  fetchAccount: jest.fn(),
  fetchAccountCreationTime: jest.fn(),
  fetchTransactions: jest.fn(),
  fetchOperations: jest.fn(),
}));

jest.unstable_mockModule("../src/soroban.js", () => ({
  submitSignalsOnChain: jest.fn(),
  issueCredentialOnChain: jest.fn(),
}));

const { app } = await import("../src/app.js");
const {
  fetchAccount,
  fetchAccountCreationTime,
  fetchTransactions,
  fetchOperations,
} = await import("../src/horizon.js");
const { submitSignalsOnChain, issueCredentialOnChain } = await import("../src/soroban.js");

const VALID_ADDRESS = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

describe("GET /health", () => {
  it("returns ok with security headers", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("GET /signals/:address", () => {
  it("returns 400 for invalid address", async () => {
    const res = await request(app).get("/signals/notanaddress");
    expect(res.status).toBe(400);
  });

  it("returns 404 when account not found without calling tx/ops", async () => {
    fetchAccount.mockResolvedValue(null);
    const res = await request(app).get(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(404);
  });

  it("returns signals using account creation time", async () => {
    const created = new Date(Date.now() - 86_400_000 * 365).toISOString();
    fetchAccount.mockResolvedValue({ last_modified_time: new Date().toISOString() });
    fetchAccountCreationTime.mockResolvedValue(created);
    fetchTransactions.mockResolvedValue(new Array(50).fill({}));
    fetchOperations.mockResolvedValue([
      { type: "invoke_host_function" },
      { type: "payment" },
    ]);
    const res = await request(app).get(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body.address).toBe(VALID_ADDRESS);
    expect(res.body.signals.txVolume).toBe(32); // sqrt(50/500) * 100
    expect(res.body.signals.defiInteractions).toBe(7); // sqrt(1/200) * 100
    expect(res.body.signals.accountAgeDays).toBe(50); // 365 / 730 * 100
    expect(res.body.signals.estimatedScore).toBeGreaterThan(0);
  });
});

describe("Write endpoints (API key protected)", () => {
  beforeEach(() => {
    process.env.ORACLE_API_KEY = "test-secret";
  });

  it("rejects POST /signals/:address without valid API key", async () => {
    const res = await request(app).post(`/signals/${VALID_ADDRESS}`);
    expect(res.status).toBe(401);
  });

  it("submits signals on-chain when authorized", async () => {
    fetchAccount.mockResolvedValue({ last_modified_time: new Date().toISOString() });
    fetchAccountCreationTime.mockResolvedValue(new Date().toISOString());
    fetchTransactions.mockResolvedValue([]);
    fetchOperations.mockResolvedValue([]);
    submitSignalsOnChain.mockResolvedValue({ hash: "tx_abc123", status: "SUCCESS" });

    const res = await request(app)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "test-secret")
      .send({ activeCredentials: 2, governanceVotes: 5 });

    expect(res.status).toBe(200);
    expect(res.body.txHash).toBe("tx_abc123");
  });

  it("issues credential on-chain when authorized", async () => {
    issueCredentialOnChain.mockResolvedValue({ hash: "tx_cred456", status: "SUCCESS" });

    const res = await request(app)
      .post("/credentials/issue")
      .set("x-api-key", "test-secret")
      .send({
        subject: VALID_ADDRESS,
        credentialType: "KYC",
        contentHashHex: "a".repeat(64),
      });

    expect(res.status).toBe(200);
    expect(res.body.txHash).toBe("tx_cred456");
  });

  it("rejects invalid activeCredentials and past expiresAt", async () => {
    const badSig = await request(app)
      .post(`/signals/${VALID_ADDRESS}`)
      .set("x-api-key", "test-secret")
      .send({ activeCredentials: -5 });
    expect(badSig.status).toBe(400);

    const badExp = await request(app)
      .post("/credentials/issue")
      .set("x-api-key", "test-secret")
      .send({
        subject: VALID_ADDRESS,
        credentialType: "KYC",
        contentHashHex: "a".repeat(64),
        expiresAt: 100,
      });
    expect(badExp.status).toBe(400);
  });
});

describe("Rate limiting", () => {
  it("returns 429 when request limit is exceeded", async () => {
    for (let i = 0; i < 60; i++) {
      const res = await request(app).get("/health").set("x-test-rate-limit", "1");
      expect(res.status).toBe(200);
    }
    const blocked = await request(app).get("/health").set("x-test-rate-limit", "1");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe("rate limit exceeded");
  });
});
