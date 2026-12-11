import {
  buildCredentialCommitment,
  verifyCredentialCommitment,
  encodeCommitmentPreimage,
  generateSalt,
  COMMITMENT_DOMAIN,
  SALT_LENGTH,
} from "../commitment";

const ISSUER = "GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY";
const SUBJECT = "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX";
const SALT = new Uint8Array(32).fill(7);

function baseInput(overrides: Partial<Parameters<typeof buildCredentialCommitment>[0]> = {}) {
  return {
    issuer: ISSUER,
    subject: SUBJECT,
    credentialType: "KYC",
    expiresAt: 0n,
    document: '{"name":"Alice","country":"US"}',
    salt: SALT,
    ...overrides,
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("salted credential commitments", () => {
  it("is deterministic for the same salt and input", async () => {
    const a = await buildCredentialCommitment(baseInput());
    const b = await buildCredentialCommitment(baseInput());
    expect(hex(a.commitment)).toBe(hex(b.commitment));
  });

  it("produces a 32-byte commitment the contract will accept", async () => {
    const { commitment } = await buildCredentialCommitment(baseInput());
    expect(commitment).toBeInstanceOf(Uint8Array);
    expect(commitment).toHaveLength(32);
  });

  it("changes when the salt changes", async () => {
    const a = await buildCredentialCommitment(baseInput());
    const b = await buildCredentialCommitment(
      baseInput({ salt: new Uint8Array(32).fill(8) })
    );
    expect(hex(a.commitment)).not.toBe(hex(b.commitment));
  });

  it.each([
    ["issuer", { issuer: "GANOTHERISSUER" }],
    ["subject", { subject: "GANOTHERSUBJECT" }],
    ["credentialType", { credentialType: "ProofOfHumanity" }],
    ["expiresAt", { expiresAt: 1_800_000_000n }],
    ["document", { document: '{"name":"Bob"}' }],
  ])("binds %s into the commitment", async (_field, override) => {
    const a = await buildCredentialCommitment(baseInput());
    const b = await buildCredentialCommitment(baseInput(override));
    expect(hex(a.commitment)).not.toBe(hex(b.commitment));
  });

  it("is not the bare SHA-256 of the document", async () => {
    const { commitment } = await buildCredentialCommitment(baseInput());
    const bare = new Uint8Array(
      await globalThis.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(baseInput().document as string)
      )
    );
    expect(hex(commitment)).not.toBe(hex(bare));
  });

  it("encodes the documented oir.v1 preimage prefix", () => {
    const preimage = encodeCommitmentPreimage(baseInput());
    const prefix = new TextEncoder().encode(COMMITMENT_DOMAIN);
    expect(Array.from(preimage.slice(0, prefix.length))).toEqual(
      Array.from(prefix)
    );
    expect(preimage[prefix.length]).toBe(0);
  });

  it("verifies a matching commitment and rejects a mismatch", async () => {
    const { commitment } = await buildCredentialCommitment(baseInput());
    await expect(
      verifyCredentialCommitment(baseInput(), commitment)
    ).resolves.toBe(true);
    await expect(
      verifyCredentialCommitment(
        baseInput({ subject: "GADIFFERENTSUBJECT" }),
        commitment
      )
    ).resolves.toBe(false);
  });

  it("rejects a commitment of the wrong length", async () => {
    const { commitment } = await buildCredentialCommitment(baseInput());
    await expect(
      verifyCredentialCommitment(baseInput(), commitment.slice(0, 31))
    ).resolves.toBe(false);
  });

  it("rejects a salt that is not 32 bytes", async () => {
    await expect(
      buildCredentialCommitment(baseInput({ salt: new Uint8Array(16) }))
    ).rejects.toThrow(/salt must be exactly 32 bytes/);
  });

  it("rejects out-of-range expiry", async () => {
    await expect(
      buildCredentialCommitment(baseInput({ expiresAt: -1n }))
    ).rejects.toThrow(/u64 range/);
  });

  it("generates distinct 32-byte salts", () => {
    const a = generateSalt();
    const b = generateSalt();
    expect(a).toHaveLength(SALT_LENGTH);
    expect(hex(a)).not.toBe(hex(b));
  });
});
