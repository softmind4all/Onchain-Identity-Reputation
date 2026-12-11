/**
 * Independent check of the published SDK surface this example depends on.
 *
 * Imports the built package exactly as an external developer would. No
 * network, no contract deployment: construction only.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
} from "@stellar-identity/sdk";

const config = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount: "GCUXAW63S5BNCXG7W7EFYEDZ7WPHYF6WLT3PRI76LUQ552FAALC73WKK",
  contracts: {
    soulboundToken: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
    credentialRegistry: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
    reputationScore: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
    identityAggregator: "CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2",
  },
};

test("aggregator exposes profile", () => {
  const client = new IdentityAggregatorClient(config);
  assert.equal(typeof client.profile, "function");
});

test("credential registry exposes the verifier surface", () => {
  const client = new CredentialRegistryClient(config);
  for (const method of ["has", "get", "verify", "credentialCount", "isIssuer"]) {
    assert.equal(typeof client[method], "function", method);
  }
});

test("reputation exposes score, signals, dispute and provenance", () => {
  const client = new ReputationScoreClient(config);
  for (const method of [
    "score",
    "signals",
    "dispute",
    "isDisputed",
    "oracles",
    "minOracles",
    "version",
    "oracleProvenance",
  ]) {
    assert.equal(typeof client[method], "function", method);
  }
});

test("a missing contract ID fails fast", () => {
  assert.throws(
    () =>
      new CredentialRegistryClient({
        ...config,
        contracts: { ...config.contracts, credentialRegistry: "" },
      }),
    /contract ID is not configured/
  );
});
