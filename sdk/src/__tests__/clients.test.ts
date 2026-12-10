import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import {
  SoulboundTokenClient,
  CredentialRegistryClient,
  ReputationScoreClient,
  IdentityAggregatorClient,
  type StellarIdentityConfig,
} from "../index";

const TEST_CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const TEST_SUBJECT = Keypair.random().publicKey();

const config: StellarIdentityConfig = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  contracts: {
    soulboundToken: TEST_CONTRACT,
    credentialRegistry: TEST_CONTRACT,
    reputationScore: TEST_CONTRACT,
    identityAggregator: TEST_CONTRACT,
  },
};

describe("SDK Clients", () => {
  it("throws clear error when contract ID is missing", async () => {
    const emptyConfig: StellarIdentityConfig = {
      ...config,
      contracts: {
        soulboundToken: "",
        credentialRegistry: "",
        reputationScore: "",
        identityAggregator: "",
      },
    };
    const client = new IdentityAggregatorClient(emptyConfig);
    await expect(client.profile(TEST_SUBJECT)).rejects.toThrow("Contract ID is not configured");
  });

  it("parses IdentityProfile from simulated Soroban retval", async () => {
    const client = new IdentityAggregatorClient(config);
    const fakeServer = {
      simulateTransaction: jest.fn().mockResolvedValue({
        result: {
          retval: nativeToScVal({
            subject: TEST_SUBJECT,
            has_soulbound: true,
            reputation_score: 725,
            credential_count: 3,
          }),
        },
      }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    const profile = await client.profile(TEST_SUBJECT);
    expect(profile).toEqual({
      subject: TEST_SUBJECT,
      hasSoulbound: true,
      reputationScore: 725,
      credentialCount: 3,
    });
  });

  it("parses ReputationScore signals and score", async () => {
    const client = new ReputationScoreClient(config);
    const fakeServer = {
      simulateTransaction: jest
        .fn()
        .mockResolvedValueOnce({ result: { retval: nativeToScVal(545, { type: "u32" }) } })
        .mockResolvedValueOnce({
          result: {
            retval: nativeToScVal({
              tx_volume: 80,
              credential_count: 60,
              governance_votes: 40,
              account_age_days: 50,
              defi_interactions: 20,
              updated_at: 1700000000n,
            }),
          },
        }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    expect(await client.score(TEST_SUBJECT)).toBe(545);
    const sigs = await client.signals(TEST_SUBJECT);
    expect(sigs.txVolume).toBe(80);
    expect(sigs.updatedAt).toBe(1700000000n);
  });

  it("returns null for SoulboundTokenClient.get when contract returns NotFound (#3)", async () => {
    const client = new SoulboundTokenClient(config);
    const fakeServer = {
      simulateTransaction: jest.fn().mockResolvedValue({
        error: "HostError: Error(Contract, #3)",
      }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    expect(await client.get(TEST_SUBJECT)).toBeNull();
  });

  it("parses CredentialRegistryClient.verify", async () => {
    const client = new CredentialRegistryClient(config);
    const fakeServer = {
      simulateTransaction: jest.fn().mockResolvedValue({
        result: { retval: nativeToScVal(true, { type: "bool" }) },
      }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    expect(await client.verify(TEST_SUBJECT, "KYC")).toBe(true);
  });

  it("supports ReputationScoreClient.isDisputed, minQuorum, and RPC retries", async () => {
    const client = new ReputationScoreClient(config);
    const fakeServer = {
      simulateTransaction: jest
        .fn()
        .mockRejectedValueOnce(new Error("ECONNRESET"))
        .mockResolvedValueOnce({ result: { retval: nativeToScVal(false, { type: "bool" }) } })
        .mockResolvedValueOnce({ result: { retval: nativeToScVal(3, { type: "u32" }) } }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    expect(await client.isDisputed(TEST_SUBJECT)).toBe(false);
    expect(await client.minQuorum()).toBe(3);
    expect(fakeServer.simulateTransaction).toHaveBeenCalledTimes(3);
  });

  it("parses CredentialRegistryClient.verifyCommitment", async () => {
    const client = new CredentialRegistryClient(config);
    const fakeServer = {
      simulateTransaction: jest.fn().mockResolvedValue({
        result: { retval: nativeToScVal(true, { type: "bool" }) },
      }),
    };
    (client as unknown as { server: unknown }).server = fakeServer;

    const salt = new Uint8Array(32).fill(1);
    const payloadHash = new Uint8Array(32).fill(2);
    expect(await client.verifyCommitment(TEST_SUBJECT, "KYC", salt, payloadHash)).toBe(true);
  });
});
