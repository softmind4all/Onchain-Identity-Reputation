import { Keypair } from "@stellar/stellar-sdk";
import {
  InMemoryChallengeStore,
  KeypairMessageSigner,
  PresentationVerifier,
  buildSelectiveCommitment,
  bytesToHex,
  canonicalJson,
  createChallenge,
  createCredentialResolver,
  createSelectivePresentation,
  encodeLeafPreimage,
  evaluateRequirements,
  hexToBytes,
  presentationSigningMessage,
  verifyHolderSignature,
  verifySep53Signature,
  verifySelectivePresentation,
  type ClaimValue,
  type OnChainCredentialState,
  type SelectivePresentation,
} from "../index";

const issuer = Keypair.random().publicKey();

function baseClaims(): Record<string, ClaimValue> {
  return {
    jurisdiction: "US",
    kycLevel: 3,
    accredited: true,
    birthYear: 1990,
    flags: ["kyc", "accredited"],
    nested: { tier: "gold" },
  };
}

async function setup(options: { now?: number; ttl?: number } = {}) {
  const holder = Keypair.random();
  const subject = holder.publicKey();
  const credentialType = "KYC";
  const claims = baseClaims();
  const commitment = await buildSelectiveCommitment({
    issuer,
    subject,
    credentialType,
    claims,
  });
  const verifier = "https://verifier.example";
  const challenge = createChallenge({
    verifier,
    purpose: "lending-access",
    ttlSeconds: options.ttl ?? 300,
    nowSeconds: options.now ?? 1_700_000_000,
  });
  const signer = new KeypairMessageSigner(holder);
  const presentation = await createSelectivePresentation({
    commitment,
    credential: { issuer, subject, credentialType },
    claims,
    disclose: ["kycLevel", "jurisdiction"],
    challenge,
    signer,
  });
  const state: OnChainCredentialState = {
    contentHash: commitment.contentHash,
    valid: true,
    status: "valid",
  };
  return {
    holder,
    subject,
    credentialType,
    claims,
    commitment,
    challenge,
    presentation,
    state,
    resolveCredential: async () => state,
  };
}

describe("selective disclosure", () => {
  it("leaves unrelated claims out of the presentation", async () => {
    const s = await setup();
    expect(s.presentation.disclosedClaims.map((c) => c.name).sort()).toEqual([
      "jurisdiction",
      "kycLevel",
    ]);
    const serialized = JSON.stringify(s.presentation);
    expect(serialized).not.toContain("birthYear");
    expect(serialized).not.toContain("1990");
    expect(serialized).not.toContain("accredited");
    expect(serialized).not.toContain("gold");
  });

  it("verifies a valid presentation and evaluates requirements", async () => {
    const s = await setup();
    const result = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [
        { claim: "jurisdiction", op: "in", values: ["US", "CA"] },
        { claim: "kycLevel", op: "gte", value: 2 },
      ],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.disclosedClaims).toEqual({
      jurisdiction: "US",
      kycLevel: 3,
    });
    expect(result.requirementResults?.every((r) => r.satisfied)).toBe(true);
  });

  it("verifies a single-claim presentation (one-leaf tree)", async () => {
    const holder = Keypair.random();
    const claims = { member: true };
    const commitment = await buildSelectiveCommitment({
      issuer,
      subject: holder.publicKey(),
      credentialType: "MEMBER",
      claims,
    });
    const challenge = createChallenge({
      verifier: "v",
      purpose: "p",
      nowSeconds: 1000,
    });
    const presentation = await createSelectivePresentation({
      commitment,
      credential: {
        issuer,
        subject: holder.publicKey(),
        credentialType: "MEMBER",
      },
      claims,
      disclose: ["member"],
      challenge,
      signer: new KeypairMessageSigner(holder),
    });
    expect(presentation.disclosedClaims[0].path).toEqual([]);
    const result = await verifySelectivePresentation({
      presentation,
      requirements: [{ claim: "member", op: "equals", value: true }],
      resolveCredential: async () => ({
        contentHash: commitment.contentHash,
        valid: true,
      }),
      nowSeconds: 1001,
    });
    expect(result.ok).toBe(true);
  });

  it("handles odd leaf counts and mixed reveal subsets deterministically", async () => {
    const holder = Keypair.random();
    const claims = { a: 1, b: 2, c: 3 };
    const commitment = await buildSelectiveCommitment({
      issuer,
      subject: holder.publicKey(),
      credentialType: "ODD",
      claims,
    });
    for (const subset of [["a"], ["b"], ["c"], ["a", "c"], ["a", "b", "c"]]) {
      const challenge = createChallenge({ verifier: "v", purpose: subset.join(","), nowSeconds: 10 });
      const presentation = await createSelectivePresentation({
        commitment,
        credential: { issuer, subject: holder.publicKey(), credentialType: "ODD" },
        claims,
        disclose: subset,
        challenge,
        signer: new KeypairMessageSigner(holder),
      });
      const result = await verifySelectivePresentation({
        presentation,
        requirements: subset.map((claim) => ({ claim, op: "exists" as const })),
        resolveCredential: async () => ({ contentHash: commitment.contentHash, valid: true }),
        nowSeconds: 11,
      });
      expect(result.ok).toBe(true);
    }
  });

  it("uses supplied deterministic salts and encodes leaf preimages", async () => {
    const holder = Keypair.random();
    const salt = new Uint8Array(32).fill(9);
    const claims = { level: 1, country: "US" };
    const a = await buildSelectiveCommitment({
      issuer,
      subject: holder.publicKey(),
      credentialType: "T",
      claims,
      salts: { level: salt, country: salt },
    });
    const b = await buildSelectiveCommitment({
      issuer,
      subject: holder.publicKey(),
      credentialType: "T",
      claims,
      salts: { level: salt, country: salt },
    });
    expect(bytesToHex(a.contentHash)).toBe(bytesToHex(b.contentHash));
    const preimage = encodeLeafPreimage("level", 1, salt);
    const text = new TextDecoder().decode(preimage);
    expect(text.startsWith("oir.sd.v1\u0000leaf\u0000level\u00001\u0000")).toBe(true);
  });

  it("rejects tampered disclosed values", async () => {
    const s = await setup();
    const tampered: SelectivePresentation = {
      ...s.presentation,
      disclosedClaims: s.presentation.disclosedClaims.map((claim) =>
        claim.name === "kycLevel" ? { ...claim, value: 10 } : claim
      ),
    };
    const result = await verifySelectivePresentation({
      presentation: tampered,
      requirements: [{ claim: "kycLevel", op: "gte", value: 2 }],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join("; ")).toMatch(/signature|commitment/);
  });

  it("rejects a tampered Merkle sibling", async () => {
    const s = await setup();
    const badPath = s.presentation.disclosedClaims.map((claim) => {
      if (claim.name !== "jurisdiction") return claim;
      if (claim.path.length === 0) return claim;
      const path = [...claim.path];
      path[0] = { ...path[0], hash: "00".repeat(32) };
      return { ...claim, path };
    });
    const tampered: SelectivePresentation = {
      ...s.presentation,
      disclosedClaims: badPath,
    };
    const result = await verifySelectivePresentation({
      presentation: tampered,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain(
      "disclosed claims do not share one Merkle root"
    );
  });

  it("rejects a signature by a different holder or edited challenge", async () => {
    const s = await setup();
    const otherSignature = await new KeypairMessageSigner(Keypair.random()).signMessage(
      presentationSigningMessage(s.presentation)
    );
    const wrongHolder: SelectivePresentation = {
      ...s.presentation,
      holder: { address: s.subject, signature: bytesToHex(otherSignature) },
    };
    expect(verifyHolderSignature(wrongHolder)).toBe(false);

    const editedChallenge: SelectivePresentation = {
      ...s.presentation,
      challenge: { ...s.presentation.challenge, purpose: "other" },
    };
    const result = await verifySelectivePresentation({
      presentation: editedChallenge,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("invalid holder signature");
  });

  it("rejects expired challenges and invalid on-chain state", async () => {
    const s = await setup();
    const expired = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.expiresAt,
    });
    expect(expired.ok).toBe(false);
    expect(expired.errors).toContain("challenge expired");

    const revoked = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [],
      resolveCredential: async () => ({
        contentHash: s.commitment.contentHash,
        valid: false,
        status: "issuer_suspended",
      }),
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(revoked.ok).toBe(false);
    expect(revoked.errors.join("; ")).toMatch(/issuer_suspended/);

    const missing = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [],
      resolveCredential: async () => null,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(missing.ok).toBe(false);

    const wrongHash = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [],
      resolveCredential: async () => ({
        contentHash: new Uint8Array(32),
        valid: true,
      }),
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(wrongHash.ok).toBe(false);
    expect(wrongHash.errors.join("; ")).toMatch(/on-chain content hash/);
  });

  it("rejects unrequested requirements without leaking undisclosed claims", async () => {
    const s = await setup();
    const result = await verifySelectivePresentation({
      presentation: s.presentation,
      requirements: [{ claim: "accredited", op: "equals", value: true }],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(result.ok).toBe(false);
    expect(result.requirementResults?.[0].reason).toBe("claim was not disclosed");
    expect(result.disclosedClaims).not.toHaveProperty("accredited");
  });

  it("bounds proof depth and rejects duplicate or malformed claims", async () => {
    const s = await setup();
    const deep: SelectivePresentation = {
      ...s.presentation,
      disclosedClaims: [
        {
          ...s.presentation.disclosedClaims[0],
          path: Array.from({ length: 33 }, () => ({
            side: "right" as const,
            hash: "00".repeat(32),
          })),
        },
      ],
    };
    const deepResult = await verifySelectivePresentation({
      presentation: deep,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(deepResult.ok).toBe(false);

    const duplicate: SelectivePresentation = {
      ...s.presentation,
      disclosedClaims: [
        s.presentation.disclosedClaims[0],
        s.presentation.disclosedClaims[0],
      ],
    };
    const dupResult = await verifySelectivePresentation({
      presentation: duplicate,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(dupResult.ok).toBe(false);
    expect(dupResult.errors).toContain("invalid or duplicate disclosed claim");
  });

  it("supports challenge issuance, single-use consumption, replay and expiry", async () => {
    const s = await setup({ now: 1000, ttl: 60 });
    const store = new InMemoryChallengeStore();
    const verifier = new PresentationVerifier({
      verifier: "https://verifier.example",
      resolveCredential: s.resolveCredential,
      store,
      nowSeconds: () => 1001,
    });
    const challenge = await verifier.issueChallenge({
      purpose: "lending-access",
      ttlSeconds: 60,
    });
    expect(store.size()).toBe(1);
    const presentation = await createSelectivePresentation({
      commitment: s.commitment,
      credential: { issuer, subject: s.subject, credentialType: s.credentialType },
      claims: s.claims,
      disclose: ["kycLevel"],
      challenge,
      signer: new KeypairMessageSigner(s.holder),
    });
    const ok = await verifier.verify(presentation, [
      { claim: "kycLevel", op: "equals", value: 3 },
    ]);
    expect(ok.ok).toBe(true);
    const replay = await verifier.verify(presentation, []);
    expect(replay.ok).toBe(false);
    expect(replay.errors.join("; ")).toMatch(/already used|unknown/);

    const unknown = await verifySelectivePresentation({
      presentation: { ...s.presentation, challenge: challenge },
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: 1001,
    });
    expect(unknown.ok).toBe(false);
    expect(unknown.errors.join("; ")).toMatch(/signature|verifier/);

    let now = 2000;
    const expiryVerifier = new PresentationVerifier({
      verifier: "https://verifier.example",
      resolveCredential: s.resolveCredential,
      nowSeconds: () => now,
    });
    const short = await expiryVerifier.issueChallenge({
      purpose: "lending-access",
      ttlSeconds: 30,
    });
    const expiredPresentation = await createSelectivePresentation({
      commitment: s.commitment,
      credential: { issuer, subject: s.subject, credentialType: s.credentialType },
      claims: s.claims,
      disclose: ["kycLevel"],
      challenge: short,
      signer: new KeypairMessageSigner(s.holder),
    });
    now = 2031;
    const expired = await expiryVerifier.verify(expiredPresentation, []);
    expect(expired.ok).toBe(false);
    expect(expired.errors).toContain("challenge expired");
  });

  it("rejects mismatched verifier and stored challenge fields", async () => {
    const s = await setup();
    const store = new InMemoryChallengeStore();
    await store.save(s.challenge);
    const crossVerifier = new PresentationVerifier({
      verifier: "https://other.example",
      resolveCredential: s.resolveCredential,
      store,
      nowSeconds: () => s.challenge.issuedAt + 1,
    });
    const mismatch = await crossVerifier.verify(s.presentation, []);
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors).toContain("challenge verifier mismatch");

    await store.save({ ...s.presentation.challenge, purpose: "p" });
    const raw = await verifySelectivePresentation({
      presentation: {
        ...s.presentation,
        challenge: { ...s.presentation.challenge, nonce: "zz" },
      },
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(raw.ok).toBe(false);

    const tamperedStore: InMemoryChallengeStore = new InMemoryChallengeStore();
    await tamperedStore.save({ ...s.challenge, purpose: "different" });
    const mismatchVerifier = new PresentationVerifier({
      verifier: "https://verifier.example",
      resolveCredential: s.resolveCredential,
      store: tamperedStore,
      nowSeconds: () => s.challenge.issuedAt + 1,
    });
    const changed = await mismatchVerifier.verify(s.presentation, []);
    expect(changed.ok).toBe(false);
    expect(changed.errors).toContain(
      "challenge does not match the issued challenge"
    );
  });

  it("evaluates all requirement operators including failures", () => {
    const disclosed: Record<string, ClaimValue> = {
      name: "Alice",
      level: 5,
      score: 99.5,
      flag: true,
      nothing: null,
    };
    expect(evaluateRequirements(disclosed, [{ claim: "name", op: "exists" }])[0].satisfied).toBe(true);
    expect(evaluateRequirements(disclosed, [{ claim: "nothing", op: "exists" }])[0].satisfied).toBe(false);
    expect(evaluateRequirements(disclosed, [{ claim: "missing", op: "exists" }])[0].reason).toBe("claim was not disclosed");
    expect(evaluateRequirements(disclosed, [{ claim: "name", op: "equals", value: "Alice" }])[0].satisfied).toBe(true);
    expect(evaluateRequirements(disclosed, [{ claim: "name", op: "notEquals", value: "Bob" }])[0].satisfied).toBe(true);
    expect(evaluateRequirements(disclosed, [{ claim: "level", op: "in", values: [1, 5] }])[0].satisfied).toBe(true);
    expect(evaluateRequirements(disclosed, [{ claim: "level", op: "lte", value: 5 }])[0].satisfied).toBe(true);
    expect(evaluateRequirements(disclosed, [{ claim: "name", op: "gte", value: 5 }])[0].satisfied).toBe(false);
    expect(evaluateRequirements(disclosed, [{ claim: "score", op: "gte", value: 99 }])[0].satisfied).toBe(true);
    expect(
      evaluateRequirements(disclosed, [
        { claim: "flag", op: "unknown" as "exists" },
      ])[0].satisfied
    ).toBe(false);
  });

  it("serializes canonical JSON deterministically and rejects bad values", () => {
    expect(canonicalJson({ b: 1, a: [true, null, "x"] })).toBe(
      '{"a":[true,null,"x"],"b":1}'
    );
    expect(() => canonicalJson({ a: undefined })).toThrow(/undefined/);
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson(() => 1)).toThrow(/unsupported/);
  });

  it("validates inputs and rejects malformed presentations", async () => {
    await expect(
      buildSelectiveCommitment({
        issuer,
        subject: "G...",
        credentialType: "KYC",
        claims: {},
      })
    ).rejects.toThrow(/at least one claim/);
    await expect(
      buildSelectiveCommitment({
        issuer: "",
        subject: "G...",
        credentialType: "KYC",
        claims: { a: 1 },
      })
    ).rejects.toThrow(/required/);
    await expect(
      buildSelectiveCommitment({
        issuer,
        subject: "G...",
        credentialType: "KYC",
        claims: { a: 1 },
        salts: { a: new Uint8Array(1) },
      })
    ).rejects.toThrow(/salt/);

    const s = await setup();
    await expect(
      createSelectivePresentation({
        commitment: s.commitment,
        credential: { issuer, subject: s.subject, credentialType: "KYC" },
        claims: s.claims,
        disclose: ["notAClaim"],
        challenge: s.challenge,
        signer: new KeypairMessageSigner(s.holder),
      })
    ).rejects.toThrow(/not part of the commitment/);
    await expect(
      createSelectivePresentation({
        commitment: s.commitment,
        credential: { issuer, subject: s.subject, credentialType: "KYC" },
        claims: s.claims,
        disclose: [],
        challenge: s.challenge,
        signer: new KeypairMessageSigner(s.holder),
      })
    ).rejects.toThrow(/at least one claim/);
    await expect(
      createSelectivePresentation({
        commitment: s.commitment,
        credential: { issuer, subject: s.subject, credentialType: "KYC" },
        claims: { ...s.claims, kycLevel: 9 },
        disclose: ["kycLevel"],
        challenge: s.challenge,
        signer: new KeypairMessageSigner(s.holder),
      })
    ).rejects.toThrow(/does not match commitment/);
    await expect(
      createSelectivePresentation({
        commitment: s.commitment,
        credential: { issuer, subject: s.subject, credentialType: "KYC" },
        claims: s.claims,
        disclose: ["kycLevel"],
        challenge: s.challenge,
        signer: new KeypairMessageSigner(Keypair.random()),
      })
    ).rejects.toThrow(/credential subject/);
    await expect(
      createSelectivePresentation({
        commitment: s.commitment,
        credential: { issuer, subject: s.subject, credentialType: "KYC" },
        claims: s.claims,
        disclose: ["kycLevel"],
        challenge: { ...s.challenge, nonce: "bad" },
        signer: new KeypairMessageSigner(s.holder),
      })
    ).rejects.toThrow(/challenge nonce/);

    expect(() => createChallenge({ verifier: "", purpose: "p" })).toThrow(/required/);
    expect(() =>
      createChallenge({ verifier: "v", purpose: "p", ttlSeconds: 0 })
    ).toThrow(/ttlSeconds/);
    expect(() => hexToBytes("abc")).toThrow(/hex/);
    expect(() => hexToBytes("zz")).toThrow(/hex/);
    expect(bytesToHex(hexToBytes("0x00ff"))).toBe("00ff");

    const malformed = { ...s.presentation, version: "wrong" };
    const res = await verifySelectivePresentation({
      presentation: malformed as unknown as SelectivePresentation,
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(res.ok).toBe(false);

    const noClaims = await verifySelectivePresentation({
      presentation: { ...s.presentation, disclosedClaims: [] },
      requirements: [],
      resolveCredential: s.resolveCredential,
      nowSeconds: s.challenge.issuedAt + 1,
    });
    expect(noClaims.ok).toBe(false);
  });

  it("builds an SDK credential resolver with suspension checks", async () => {
    const s = await setup();
    let suspended = false;
    const resolver = createCredentialResolver({
      get: async () => ({
        issuer,
        contentHash: s.commitment.contentHash,
        expiresAt: 0n,
      }),
      verify: async () => true,
      isSuspended: async () => suspended,
    });
    const query = { issuer, subject: s.subject, credentialType: "KYC" };
    expect(await resolver(query)).toEqual({
      contentHash: s.commitment.contentHash,
      valid: true,
      status: "valid",
    });
    suspended = true;
    expect(await resolver(query)).toEqual({
      contentHash: s.commitment.contentHash,
      valid: false,
      status: "issuer_suspended",
    });
    const absent = createCredentialResolver({
      get: async () => null,
      verify: async () => false,
      isSuspended: async () => false,
    });
    expect(await absent(query)).toBeNull();
  });

  test("verifySep53Signature accepts a real SEP-53 signature and rejects bad input", async () => {
    const holder = Keypair.random();
    const message = "lending demo auth\nnonce: abc";
    const signature = new Uint8Array(holder.signMessage(message));
    expect(verifySep53Signature(holder.publicKey(), message, signature)).toBe(
      true
    );
    expect(
      verifySep53Signature(holder.publicKey(), message + "!", signature)
    ).toBe(false);
    expect(
      verifySep53Signature(holder.publicKey(), message, signature.slice(1))
    ).toBe(false);
    expect(verifySep53Signature("not-an-address", message, signature)).toBe(
      false
    );
  });
});
