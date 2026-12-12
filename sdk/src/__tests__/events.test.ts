import { nativeToScVal } from "@stellar/stellar-sdk";
import { discoverCredentialTypes } from "../events";
import type { StellarIdentityConfig } from "../types";

const SUBJECT = "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX";
const ISSUER = "GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY";

const config: StellarIdentityConfig = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  contracts: {
    soulboundToken: "CAO5",
    credentialRegistry: "CD6T",
    reputationScore: "CCBX",
    identityAggregator: "CCSP",
  },
};

function event(name: string, subject: string, type: string, ledger: number, issuer?: string) {
  return {
    topic: [nativeToScVal(name, { type: "symbol" })],
    value: nativeToScVal(issuer ? [subject, type, issuer] : [subject, type]),
    ledger,
  };
}

function fakeServer(events: unknown[]) {
  return {
    getLatestLedger: jest.fn(async () => ({ sequence: 100_000 })),
    getEvents: jest.fn(async () => ({ events, cursor: undefined })),
  };
}

describe("discoverCredentialTypes", () => {
  it("returns issued types for the subject only", async () => {
    const server = fakeServer([
      event("issue", SUBJECT, "KYC", 10, ISSUER),
      event("issue", SUBJECT, "DAO", 12, ISSUER),
      event("issue", "GOTHER", "KYC", 13, ISSUER),
    ]);
    const found = await discoverCredentialTypes(config, SUBJECT, {
      server: server as never,
    });
    expect(found.map((f) => f.credentialType)).toEqual(["DAO", "KYC"]);
    expect(found[0]).toMatchObject({ lastEvent: "issued", issuer: ISSUER });
  });

  it("keeps the newest event per type", async () => {
    const server = fakeServer([
      event("issue", SUBJECT, "KYC", 10, ISSUER),
      event("revoke", SUBJECT, "KYC", 20),
    ]);
    const found = await discoverCredentialTypes(config, SUBJECT, {
      server: server as never,
    });
    expect(found).toEqual([
      { credentialType: "KYC", lastLedger: 20, lastEvent: "revoked" },
    ]);
  });

  it("ignores unrelated events", async () => {
    const server = fakeServer([
      { topic: [nativeToScVal("mint", { type: "symbol" })], value: nativeToScVal(SUBJECT), ledger: 5 },
    ]);
    const found = await discoverCredentialTypes(config, SUBJECT, {
      server: server as never,
    });
    expect(found).toEqual([]);
  });

  it("fails fast when the contract is not configured", async () => {
    await expect(
      discoverCredentialTypes(
        { ...config, contracts: { ...config.contracts, credentialRegistry: "" } },
        SUBJECT
      )
    ).rejects.toThrow(/not configured/);
  });
});
