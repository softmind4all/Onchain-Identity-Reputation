import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, hash } from "@stellar/stellar-sdk";
import {
  buildSelectiveCommitment,
  createChallenge,
  generateSalt,
  hexToBytes,
  verifySelectivePresentation,
} from "@stellar-identity/sdk/browser";
import {
  DEFAULT_REQUIREMENTS,
  buildPresentationFromPack,
  parseCredentialPack,
  parseRequirements,
} from "../src/lib/disclosure-core.mjs";

const bytesToHex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function makePack() {
  const issuer = Keypair.random();
  const holder = Keypair.random();
  const claims = { kycLevel: 3, country: "US", birthYear: 1990 };
  const salts = {
    kycLevel: bytesToHex(generateSalt()),
    country: bytesToHex(generateSalt()),
    birthYear: bytesToHex(generateSalt()),
  };
  return { issuer, holder, claims, salts };
}

async function commitmentFor(pack) {
  return buildSelectiveCommitment({
    issuer: pack.issuer.publicKey(),
    subject: pack.holder.publicKey(),
    credentialType: "KYC",
    claims: pack.claims,
    salts: Object.fromEntries(
      Object.entries(pack.salts).map(([name, hex]) => [name, hexToBytes(hex)])
    ),
  });
}

test("builds a presentation that reveals only selected claims and verifies on-chain state", async () => {
  const pack = makePack();
  const commitment = await commitmentFor(pack);
  const packText = JSON.stringify({
    issuer: pack.issuer.publicKey(),
    subject: pack.holder.publicKey(),
    credentialType: "KYC",
    contentHash: bytesToHex(commitment.contentHash),
    claims: pack.claims,
    salts: pack.salts,
  });
  const challenge = createChallenge({
    verifier: "lending-demo.verifier",
    purpose: "lending-kyc",
    nowSeconds: 1_800_000_000,
  });
  const built = await buildPresentationFromPack({
    packText,
    challenge,
    disclose: ["kycLevel", "country"],
    signer: {
      publicKey: () => pack.holder.publicKey(),
      signMessage: async (message) =>
        new Uint8Array(pack.holder.signMessage(message)),
    },
  });
  assert.equal(built.contentHash, bytesToHex(commitment.contentHash));
  const serialized = JSON.stringify(built.presentation);
  assert.match(serialized, /kycLevel/);
  assert.match(serialized, /country/);
  assert.doesNotMatch(serialized, /birthYear/);
  assert.doesNotMatch(serialized, /1990/);

  const result = await verifySelectivePresentation({
    presentation: built.presentation,
    requirements: [
      { claim: "kycLevel", op: "gte", value: 2 },
      { claim: "country", op: "in", values: ["US", "CA"] },
    ],
    resolveCredential: async () => ({
      contentHash: commitment.contentHash,
      valid: true,
      status: "valid",
    }),
    nowSeconds: 1_800_000_001,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.disclosedClaims, { kycLevel: 3, country: "US" });
  assert.equal(result.requirementResults.every((r) => r.satisfied), true);
});

test("rejects packs for another subject, bad content hash and missing salts", async () => {
  const pack = makePack();
  const commitment = await commitmentFor(pack);
  const base = {
    issuer: pack.issuer.publicKey(),
    subject: pack.holder.publicKey(),
    credentialType: "KYC",
    claims: pack.claims,
    salts: pack.salts,
  };
  const challenge = createChallenge({
    verifier: "lending-demo.verifier",
    purpose: "lending-kyc",
    nowSeconds: 1_800_000_000,
  });
  const signer = {
    publicKey: () => pack.holder.publicKey(),
    signMessage: async (message) =>
      new Uint8Array(pack.holder.signMessage(message)),
  };
  await assert.rejects(
    buildPresentationFromPack({
      packText: JSON.stringify({
        ...base,
        subject: Keypair.random().publicKey(),
      }),
      challenge,
      disclose: ["kycLevel"],
      signer,
    }),
    /does not match the connected wallet/
  );
  const originalHash = bytesToHex(commitment.contentHash);
  await assert.rejects(
    buildPresentationFromPack({
      packText: JSON.stringify({
        ...base,
        contentHash:
          (originalHash[0] === "0" ? "1" : "0") + originalHash.slice(1),
      }),
      challenge,
      disclose: ["kycLevel"],
      signer,
    }),
    /does not match its claims\/salts/
  );
  const { birthYear, ...missingSalt } = pack.salts;
  assert.throws(
    () => parseCredentialPack(JSON.stringify({ ...base, salts: missingSalt })),
    /salt for birthYear is missing/
  );
  assert.throws(
    () =>
      parseCredentialPack(
        JSON.stringify({ ...base, salts: { ...pack.salts, birthYear: "00" } })
      ),
    /must be 32 bytes/
  );
  assert.throws(() => parseCredentialPack("not json"), /not valid JSON/);
});

test("parses requirements and rejects malformed input", () => {
  assert.deepEqual(
    parseRequirements(JSON.stringify(DEFAULT_REQUIREMENTS)),
    DEFAULT_REQUIREMENTS
  );
  assert.throws(() => parseRequirements("{}"), /non-empty JSON array/);
  assert.throws(() => parseRequirements("[]"), /non-empty JSON array/);
  assert.throws(
    () => parseRequirements('[{"claim":"x","op":"wat"}]'),
    /unsupported op/
  );
  assert.throws(
    () => parseRequirements('[{"op":"exists"}]'),
    /claim name/
  );
});
