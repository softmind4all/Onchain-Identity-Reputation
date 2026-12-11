import { describe, expect, test } from "@jest/globals";
import { createProtocolReader } from "../src/protocol-reader.js";
import { ContractNotConfiguredError } from "../src/protocol-api.js";

const SOURCE = "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK";

describe("createProtocolReader", () => {
  test("reports configuration metadata without touching the network", () => {
    const reader = createProtocolReader({
      SOROBAN_RPC_URL: "https://rpc.example",
      NETWORK_PASSPHRASE: "Test",
      REPUTATION_CONTRACT: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
      STELLAR_SOURCE_ACCOUNT: SOURCE,
    });
    const metadata = reader.metadata();
    expect(metadata.network.rpcUrl).toBe("https://rpc.example");
    expect(metadata.contracts.reputationScore).toBe(
      "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4"
    );
    expect(metadata.contracts.credentialRegistry).toBe("");
    expect(metadata.scoreVersion).toBe(3);
  });

  test("fails with CONTRACT_NOT_CONFIGURED before importing the SDK", async () => {
    const reader = createProtocolReader({ STELLAR_SOURCE_ACCOUNT: SOURCE });
    await expect(reader.isIssuer(SOURCE)).rejects.toBeInstanceOf(
      ContractNotConfiguredError
    );
    await expect(reader.identityProfile(SOURCE)).rejects.toBeInstanceOf(
      ContractNotConfiguredError
    );
    await expect(reader.reputation(SOURCE)).rejects.toBeInstanceOf(
      ContractNotConfiguredError
    );
  });

  test("requires a source account for reads", async () => {
    const reader = createProtocolReader({
      CREDENTIAL_CONTRACT: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
    });
    await expect(reader.credentialCount(SOURCE)).rejects.toThrow(
      /read source account is required/
    );
  });
});
