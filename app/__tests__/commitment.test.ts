import {
  buildSaltedCommitmentHex,
  bytesToHex,
} from "../src/lib/commitment";

const base = {
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  subject: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  credentialType: "KYC",
  expiresAt: 1_900_000_000n,
  document: '{"name":"Ada","country":"GB"}',
};

describe("buildSaltedCommitmentHex", () => {
  it("returns 32-byte hex commitment and salt", async () => {
    const { commitmentHex, saltHex } = await buildSaltedCommitmentHex(base);
    expect(commitmentHex).toMatch(/^[0-9a-f]{64}$/);
    expect(saltHex).toMatch(/^[0-9a-f]{64}$/);
    expect(commitmentHex).not.toBe(saltHex);
  });

  it("produces a different commitment each time because the salt is random", async () => {
    const a = await buildSaltedCommitmentHex(base);
    const b = await buildSaltedCommitmentHex(base);
    expect(a.saltHex).not.toBe(b.saltHex);
    expect(a.commitmentHex).not.toBe(b.commitmentHex);
  });

  it("binds the issuer, subject, type, expiry and document", async () => {
    const salt = new Uint8Array(32).fill(7);
    const baseline = await buildSaltedCommitmentHex({ ...base, salt });
    expect(baseline.saltHex).toBe(bytesToHex(salt));

    const variants = [
      { ...base, issuer: base.subject },
      { ...base, subject: base.issuer },
      { ...base, credentialType: "DAO_MEMBER" },
      { ...base, expiresAt: 0n },
      { ...base, document: '{"name":"Ada","country":"US"}' },
    ];
    for (const variant of variants) {
      const out = await buildSaltedCommitmentHex({ ...variant, salt });
      expect(out.commitmentHex).toMatch(/^[0-9a-f]{64}$/);
      expect(out.commitmentHex).not.toBe(baseline.commitmentHex);
    }
  });

  it("is deterministic for a fixed salt", async () => {
    const salt = new Uint8Array(32).fill(9);
    const a = await buildSaltedCommitmentHex({ ...base, salt });
    const b = await buildSaltedCommitmentHex({ ...base, salt });
    expect(a.commitmentHex).toBe(b.commitmentHex);
  });

  it("rejects an empty subject", async () => {
    await expect(
      buildSaltedCommitmentHex({ ...base, subject: "   " })
    ).rejects.toThrow();
  });

  it("encodes bytes as lowercase hex", () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe("000fff");
  });
});
