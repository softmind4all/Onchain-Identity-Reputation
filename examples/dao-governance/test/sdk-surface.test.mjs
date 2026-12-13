import test from "node:test";
import assert from "node:assert/strict";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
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
  assert.equal(typeof discoverCredentialTypes, "function");
});

test("the clients expose the read methods this example calls", () => {
  const prototypeOf = (Client) => Client.prototype;
  for (const method of ["profile"]) {
    assert.equal(typeof prototypeOf(IdentityAggregatorClient)[method], "function");
  }
  for (const method of ["has", "get"]) {
    assert.equal(typeof prototypeOf(CredentialRegistryClient)[method], "function");
  }
  for (const method of [
    "score",
    "signals",
    "minOracles",
    "dispute",
    "maxSignalAge",
  ]) {
    assert.equal(typeof prototypeOf(ReputationScoreClient)[method], "function");
  }
});
