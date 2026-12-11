import { describe, expect, test } from "@jest/globals";
import { createProtocolReader } from "../src/protocol-reader.js";
import { ContractNotConfiguredError } from "../src/protocol-api.js";

const SOURCE = "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK";

describe("createProtocolReader", () => {
  test("reports configuration metadata without touching the network", () => {
    const reader = createProtocolReader({
      SOROBAN_RPC_URL: "https://rpc.example",
      NETWORK_PASSPHRASE: "Test",
      REPUTATION_CONTRACT: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
      STELLAR_SOURCE_ACCOUNT: SOURCE,
    });
    const metadata = reader.metadata();
    expect(metadata.network.rpcUrl).toBe("https://rpc.example");
    expect(metadata.contracts.reputationScore).toBe(
      "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2"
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
      CREDENTIAL_CONTRACT: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
    });
    await expect(reader.credentialCount(SOURCE)).rejects.toThrow(
      /read source account is required/
    );
  });
});
