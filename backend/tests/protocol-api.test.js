import express from "express";
import request from "supertest";
import { describe, expect, test } from "@jest/globals";
import {
  ContractNotConfiguredError,
  SCORE_WEIGHTS,
  createProtocolRouter,
  explainScore,
} from "../src/protocol-api.js";

const ADDRESS = "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK";
const ORACLE = "GBB72Z56H5B37KRFTXCOODKQNL6GQQT3TIF3QOXJMUDNBHD5KJ6EQHQQ";
const NOW = 1_800_000_000;

function build(readOverrides = {}) {
  const read = {
    metadata: () => ({
      network: { rpcUrl: "https://rpc.example", passphrase: "Test" },
      contracts: { reputationScore: "C..." },
      scoreVersion: 3,
      scoreWeights: { ...SCORE_WEIGHTS },
    }),
    identityProfile: async () => ({
      hasSoulbound: true,
      reputationScore: 640,
      credentialCount: 2,
    }),
    credentialCount: async () => 2,
    credentialTypes: async () => ["KYC", "DAO"],
    credential: async () => null,
    isIssuer: async () => true,
    dispute: async () => null,
    reputation: async () => ({
      score: 445,
      disputed: false,
      dispute: null,
      signals: {
        txVolume: 40,
        credentialCount: 60,
        governanceVotes: 20,
        accountAgeDays: 80,
        defiInteractions: 10,
        updatedAt: NOW - 60,
        oracleCount: 3,
      },
      oracleCount: 3,
      minOracles: 2,
      maxSignalAge: 604_800,
      weights: [250, 300, 150, 150, 150],
      credentialRegistry: "CREG",
      scoreHistory: [
        {
          oracle: ORACLE,
          nonce: 1,
          submittedScore: 445,
          aggregateScore: 445,
          updatedAt: NOW - 60,
        },
      ],
      corrections: [],
    }),
    scoreHistory: async () => [
      {
        oracle: ORACLE,
        nonce: 1,
        submittedScore: 445,
        aggregateScore: 445,
        updatedAt: NOW - 60,
      },
    ],
    corrections: async () => [
      {
        resolver: ORACLE,
        reason: "bad oracle",
        evidenceHash: "ab".repeat(32),
        clearSignals: false,
        resolvedAt: NOW,
        priorScore: 445,
        newScore: 300,
      },
    ],
    history: async () => [
      {
        contract: "reputationScore",
        contractId: "CREP",
        kind: "score_updated",
        ledger: 42,
        txHash: "ab".repeat(32),
        value: ["subject", "oracle", 445],
      },
    ],
    oracles: async () => ({
      oracles: [
        { address: ORACLE, provenance: { name: "Acme", url: "https://a", recordedAt: NOW } },
        { address: ADDRESS, provenance: null },
      ],
      minOracles: 2,
      version: 3,
    }),
    ...readOverrides,
  };
  const app = express();
  app.use(
    "/v1",
    createProtocolRouter({ read, now: () => NOW })
  );
  return app;
}

describe("explainScore", () => {
  test("matches the contract formula", () => {
    const signals = {
      txVolume: 40,
      credentialCount: 60,
      governanceVotes: 20,
      accountAgeDays: 80,
      defiInteractions: 10,
    };
    const explanation = explainScore(signals, 445);
    expect(explanation.computedFromSignals).toBe(445);
    expect(explanation.weightedSum).toBe(44_500);
    expect(explanation.factors).toHaveLength(5);
  });

  test("clamps at the protocol maximum", () => {
    const maxed = {
      txVolume: 100,
      credentialCount: 100,
      governanceVotes: 100,
      accountAgeDays: 100,
      defiInteractions: 100,
    };
    expect(explainScore(maxed, 1000).computedFromSignals).toBe(1000);
  });
});

describe("GET /v1", () => {
  test("returns contract metadata", async () => {
    const res = await request(build()).get("/v1/contracts");
    expect(res.status).toBe(200);
    expect(res.body.scoreVersion).toBe(3);
    expect(res.body.contracts.reputationScore).toBe("C...");
    expect(res.body.scoreWeights.credentialCount).toBe(300);
  });

  test("lists active count and stored credential types", async () => {
    const res = await request(build()).get(`/v1/credentials/${ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      address: ADDRESS,
      activeCount: 2,
      types: ["KYC", "DAO"],
      source: "credential-registry",
    });
  });

  test("returns null credential types on pre-v2 ABI", async () => {
    const res = await request(
      build({ credentialTypes: async () => null })
    ).get(`/v1/credentials/${ADDRESS}`);
    expect(res.body.types).toBeNull();
  });

  test("returns an identity profile", async () => {
    const res = await request(build()).get(`/v1/identity/${ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      address: ADDRESS,
      source: "identity-aggregator",
      profile: { hasSoulbound: true, reputationScore: 640, credentialCount: 2 },
    });
  });

  test("returns an active credential with hex content hash", async () => {
    const app = build({
      credential: async () => ({
        issuer: ORACLE,
        subject: ADDRESS,
        credentialType: "KYC",
        contentHash: "ab".repeat(32),
        issuedAt: NOW - 1000,
        expiresAt: NOW + 1000,
      }),
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}/KYC`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("valid");
    expect(res.body.credential.contentHash).toBe("ab".repeat(32));
  });

  test("marks an expired credential", async () => {
    const app = build({
      credential: async () => ({
        issuer: ORACLE,
        subject: ADDRESS,
        credentialType: "KYC",
        contentHash: "ab".repeat(32),
        issuedAt: NOW - 1000,
        expiresAt: NOW - 1,
      }),
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}/KYC`);
    expect(res.body.status).toBe("expired");
  });

  test("reports a credential from a suspended issuer as invalid", async () => {
    const app = build({
      credential: async () => ({
        issuer: ORACLE,
        subject: ADDRESS,
        credentialType: "KYC",
        contentHash: "ab".repeat(32),
        issuedAt: NOW - 1000,
        expiresAt: NOW + 1000,
        issuerSuspended: true,
      }),
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}/KYC`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("issuer_suspended");
    expect(res.body.credential.issuerSuspended).toBe(true);
  });

  test("marks the issuer state unknown when the ABI cannot answer", async () => {
    const app = build({
      credential: async () => ({
        issuer: ORACLE,
        subject: ADDRESS,
        credentialType: "KYC",
        contentHash: "ab".repeat(32),
        issuedAt: NOW - 1000,
        expiresAt: NOW + 1000,
        issuerSuspended: null,
      }),
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}/KYC`);
    expect(res.body.status).toBe("valid");
    expect(res.body.credential.issuerSuspended).toBeNull();
  });

  test("reports an absent credential without erroring", async () => {
    const res = await request(build()).get(`/v1/credentials/${ADDRESS}/KYC`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "absent", credential: null });
  });

  test("treats expiresAt 0 as no expiry", async () => {
    const app = build({
      credential: async () => ({
        issuer: ORACLE,
        subject: ADDRESS,
        credentialType: "DAO",
        contentHash: "00".repeat(32),
        issuedAt: 1,
        expiresAt: 0,
      }),
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}/DAO`);
    expect(res.body.status).toBe("valid");
  });

  test("returns reputation with an explanation and quorum context", async () => {
    const res = await request(build()).get(`/v1/reputation/${ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      address: ADDRESS,
      score: 445,
      disputed: false,
      oracleCount: 3,
      minOracles: 2,
      maxSignalAgeSeconds: 604_800,
      source: "reputation-score",
    });
    expect(res.body.explanation.computedFromSignals).toBe(445);
    expect(res.body.explanation.notes.join(" ")).toMatch(/not a guarantee/);
    expect(res.body.explanation.notes.join(" ")).toMatch(/credential registry/);
    expect(res.body.signals.updatedAt).toBe(NOW - 60);
    expect(res.body.weights).toEqual([250, 300, 150, 150, 150]);
    expect(res.body.credentialRegistry).toBe("CREG");
    expect(res.body.scoreHistory).toHaveLength(1);
    expect(res.body.corrections).toEqual([]);
  });

  test("returns score history and corrections separately", async () => {
    const res = await request(build()).get(
      `/v1/reputation/${ADDRESS}/history`
    );
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("reputation-score");
    expect(res.body.corrections[0].reason).toBe("bad oracle");
    expect(res.body.scoreHistory).toEqual([
      {
        oracle: ORACLE,
        nonce: 1,
        submittedScore: 445,
        aggregateScore: 445,
        updatedAt: NOW - 60,
      },
    ]);
  });

  test("returns bounded recent address history events", async () => {
    const res = await request(build()).get(`/v1/history/${ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(1);
    expect(res.body.events[0].kind).toBe("score_updated");
    expect(res.body.note).toMatch(/prunes events/);
  });

  test("reports history as upstream error when unconfigured", async () => {
    const app = build({ history: undefined });
    // build() spreads undefined override; ensure the method is absent.
    const read = {
      metadata: () => ({ network: {}, contracts: {}, scoreVersion: 3, scoreWeights: {} }),
      history: undefined,
    };
    const custom = express();
    custom.use("/v1", createProtocolRouter({ read }));
    const res = await request(custom).get(`/v1/history/${ADDRESS}`);
    expect(res.status).toBe(502);
    void app;
  });

  test("reports dispute status", async () => {
    const app = build({
      dispute: async () => ({ challenger: ORACLE, openedAt: NOW - 10 }),
    });
    const res = await request(app).get(`/v1/disputes/${ADDRESS}`);
    expect(res.body).toMatchObject({
      disputeStatus: "open",
      disputed: true,
      dispute: { challenger: ORACLE, openedAt: NOW - 10 },
    });
  });

  test("reports an unsupported dispute method as unavailable, not clear", async () => {
    const app = build({ dispute: async () => undefined });
    const res = await request(app).get(`/v1/disputes/${ADDRESS}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      disputeStatus: "unavailable",
      disputed: null,
      dispute: null,
    });
  });

  test("reports unavailable dispute status on the reputation route", async () => {
    const app = build({
      reputation: async () => ({
        score: 445,
        disputed: null,
        disputeAvailable: false,
        dispute: null,
        signals: {
          txVolume: 40,
          credentialCount: 60,
          governanceVotes: 20,
          accountAgeDays: 80,
          defiInteractions: 10,
          updatedAt: NOW - 60,
          oracleCount: 3,
        },
        oracleCount: 3,
        minOracles: 2,
        maxSignalAge: null,
      }),
    });
    const res = await request(app).get(`/v1/reputation/${ADDRESS}`);
    expect(res.body.disputeStatus).toBe("unavailable");
    expect(res.body.disputed).toBeNull();
  });

  test("paginates the oracle registry", async () => {
    const res = await request(build()).get("/v1/oracles?limit=1&offset=1");
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.oracles).toHaveLength(1);
    expect(res.body.oracles[0].address).toBe(ADDRESS);
    expect(res.body.oracles[0].provenance).toBeNull();
    expect(res.body.contractVersion).toBe(3);
  });

  test("rejects invalid pagination", async () => {
    for (const query of ["limit=0", "limit=501", "offset=-1", "limit=abc"]) {
      const res = await request(build()).get(`/v1/oracles?${query}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("INVALID_PAGINATION");
    }
  });

  test("rejects a malformed address on every address route", async () => {
    const routes = [
      "/v1/identity/not-an-address",
      "/v1/credentials/not-an-address",
      "/v1/credentials/not-an-address/KYC",
      "/v1/issuers/not-an-address",
      "/v1/reputation/not-an-address",
      "/v1/reputation/not-an-address/history",
      "/v1/history/not-an-address",
      "/v1/disputes/not-an-address",
    ];
    for (const route of routes) {
      const res = await request(build()).get(route);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("INVALID_ADDRESS");
    }
  });

});

describe("error mapping", () => {
  test("missing contract returns 503 CONTRACT_NOT_CONFIGURED", async () => {
    const app = build({
      isIssuer: async () => {
        throw new ContractNotConfiguredError("credentialRegistry");
      },
    });
    const res = await request(app).get(`/v1/issuers/${ADDRESS}`);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("CONTRACT_NOT_CONFIGURED");
  });

  test("archived state returns 503 RESTORE_REQUIRED", async () => {
    const app = build({
      reputation: async () => {
        throw new Error(
          "simulation requires archived ledger entries to be restored; restore the contract state and retry"
        );
      },
    });
    const res = await request(app).get(`/v1/reputation/${ADDRESS}`);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("RESTORE_REQUIRED");
  });

  test("unknown subject returns 404 NOT_FOUND", async () => {
    const app = build({
      identityProfile: async () => {
        throw new Error("account not found");
      },
    });
    const res = await request(app).get(`/v1/identity/${ADDRESS}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NOT_FOUND");
  });

  test("other failures return 502 UPSTREAM_ERROR", async () => {
    const app = build({
      credentialCount: async () => {
        throw new Error("rpc unavailable");
      },
    });
    const res = await request(app).get(`/v1/credentials/${ADDRESS}`);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("UPSTREAM_ERROR");
  });
});
