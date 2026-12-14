import test from "node:test";
import assert from "node:assert/strict";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  buildCredentialCommitment,
  discoverCredentialTypes,
} from "@stellar-identity/sdk";

/**
 * Pins the public package surface this example depends on. It reads only the
 * built `@stellar-identity/sdk` package, never SDK source files.
 */
test("the public SDK exposes every client this example uses", () => {
  assert.equal(typeof IdentityAggregatorClient, "function");
  assert.equal(typeof CredentialRegistryClient, "function");
  assert.equal(typeof ReputationScoreClient, "function");
  assert.equal(typeof buildCredentialCommitment, "function");
  assert.equal(typeof discoverCredentialTypes, "function");
});

test("the clients expose the read methods this example calls", () => {
  const prototypeOf = (Client) => Client.prototype;
  for (const method of ["profile", "hasToken"]) {
    assert.equal(typeof prototypeOf(IdentityAggregatorClient)[method], "function");
  }
  for (const method of [
    "has",
    "get",
    "verify",
    "credentialCount",
    "credentialTypes",
    "credentialStatus",
    "isSuspended",
  ]) {
    assert.equal(typeof prototypeOf(CredentialRegistryClient)[method], "function");
  }
  for (const method of [
    "score",
    "signals",
    "minOracles",
    "dispute",
    "maxSignalAge",
    "oracleProvenance",
    "corrections",
    "scoreHistory",
  ]) {
    assert.equal(typeof prototypeOf(ReputationScoreClient)[method], "function");
  }
});

test("a config without contract IDs fails fast, not silently", () => {
  assert.throws(
    () =>
      new CredentialRegistryClient({
        rpcUrl: "https://example.invalid",
        networkPassphrase: "Test SDF Network ; September 2015",
        sourceAccount:
          "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
        contracts: {
          soulboundToken: "",
          credentialRegistry: "",
          reputationScore: "",
          identityAggregator: "",
        },
      }),
    /not configured/i
  );
});
