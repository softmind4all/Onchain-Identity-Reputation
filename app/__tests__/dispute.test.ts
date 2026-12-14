import {
  MAX_CORRECTION_REASON_BYTES,
  validateCorrection,
  validateDisputeSubject,
} from "../src/lib/dispute";

const SUBJECT = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const HASH = "AB".repeat(32);

describe("validateDisputeSubject", () => {
  it("trims and accepts a valid Stellar account address", () => {
    expect(validateDisputeSubject(`  ${SUBJECT} `)).toBe(SUBJECT);
  });

  it("rejects a malformed address", () => {
    expect(() => validateDisputeSubject("not-an-address")).toThrow(
      /valid Stellar address/
    );
  });
});

describe("validateCorrection", () => {
  it("returns a trimmed reason, normalized hex and 32-byte hash", () => {
    const result = validateCorrection(`  evidence reviewed  `, `0x${HASH}`);
    expect(result.reason).toBe("evidence reviewed");
    expect(result.evidenceHashHex).toBe(HASH.toLowerCase());
    expect(result.evidenceHash).toHaveLength(32);
    expect(result.evidenceHash[0]).toBe(0xab);
  });

  it("rejects an empty or whitespace-only reason", () => {
    expect(() => validateCorrection("   ", HASH)).toThrow(
      /reason is required/
    );
  });

  it("enforces the 256-byte UTF-8 reason limit", () => {
    const atLimit = "a".repeat(MAX_CORRECTION_REASON_BYTES);
    expect(validateCorrection(atLimit, HASH).reason).toHaveLength(256);
    expect(() =>
      validateCorrection("a".repeat(MAX_CORRECTION_REASON_BYTES + 1), HASH)
    ).toThrow(/at most 256 UTF-8 bytes/);
    // 128 two-byte characters are 256 bytes; 129 are 258 bytes.
    expect(validateCorrection("é".repeat(128), HASH).reason).toHaveLength(128);
    expect(() => validateCorrection("é".repeat(129), HASH)).toThrow(
      /at most 256 UTF-8 bytes/
    );
  });

  it("rejects a malformed evidence hash", () => {
    expect(() => validateCorrection("valid reason", "abcd")).toThrow(
      /64 hexadecimal characters/
    );
  });
});
