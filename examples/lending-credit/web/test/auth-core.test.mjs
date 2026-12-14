import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import {
  authSigningMessage,
  createAuthChallenge,
  normalizeSignedMessage,
  verifyAuthSignature,
} from "../src/lib/auth-core.mjs";

const NOW = 1_800_000_000;

test("creates a challenge and verifies a real SEP-53 signature", () => {
  const holder = Keypair.random();
  const challenge = createAuthChallenge({
    verifier: "lending-demo.verifier",
    address: holder.publicKey(),
    nowSeconds: NOW,
  });
  assert.equal(challenge.version, "lending.auth.v1");
  assert.equal(challenge.expiresAt, NOW + 300);
  assert.match(challenge.nonce, /^[0-9a-f]{64}$/);
  const message = authSigningMessage(challenge);
  const signature = new Uint8Array(holder.signMessage(message));
  const verified = verifyAuthSignature({
    challenge,
    address: holder.publicKey(),
    signature,
    nowSeconds: NOW + 1,
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.message, message);
});

test("rejects expired, wrong-address and tampered signatures", () => {
  const holder = Keypair.random();
  const other = Keypair.random();
  const challenge = createAuthChallenge({
    verifier: "verifier",
    address: holder.publicKey(),
    nowSeconds: NOW,
  });
  const message = authSigningMessage(challenge);
  const signature = new Uint8Array(holder.signMessage(message));
  assert.equal(
    verifyAuthSignature({
      challenge,
      address: holder.publicKey(),
      signature,
      nowSeconds: NOW + 300,
    }).ok,
    false
  );
  assert.equal(
    verifyAuthSignature({
      challenge,
      address: other.publicKey(),
      signature,
      nowSeconds: NOW,
    }).ok,
    false
  );
  const bad = signature.slice();
  bad[0] ^= 0xff;
  assert.equal(
    verifyAuthSignature({
      challenge,
      address: holder.publicKey(),
      signature: bad,
      nowSeconds: NOW,
    }).ok,
    false
  );
  assert.equal(
    verifyAuthSignature({
      challenge: { ...challenge, nonce: "00".repeat(32) },
      address: holder.publicKey(),
      signature,
      nowSeconds: NOW,
    }).ok,
    false
  );
});

test("normalizes Freighter signature encodings", () => {
  const bytes = Uint8Array.from({ length: 64 }, (_, index) => index);
  assert.deepEqual(normalizeSignedMessage(bytes), bytes);
  assert.deepEqual(
    normalizeSignedMessage(Buffer.from(bytes)),
    bytes
  );
  assert.deepEqual(
    normalizeSignedMessage(Buffer.from(bytes).toString("base64")),
    bytes
  );
  assert.deepEqual(
    normalizeSignedMessage(
      Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
    ),
    bytes
  );
  assert.deepEqual(
    normalizeSignedMessage({ data: Array.from(bytes) }),
    bytes
  );
  assert.throws(() => normalizeSignedMessage(null), /no signature/);
  assert.throws(() => normalizeSignedMessage(42), /unsupported/);
});
