import {
  formatScore,
  parseContentHash,
  shortAddress,
} from "../src/lib/format";

describe("format helpers", () => {
  it("shortens a Stellar address", () => {
    expect(
      shortAddress(
        "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
      )
    ).toBe("GBBD…FLA5");
  });

  it("parses a 32-byte hex content hash", () => {
    const bytes = parseContentHash("00".repeat(32));
    expect(bytes).toHaveLength(32);
    expect(bytes[0]).toBe(0);
  });

  it("rejects a malformed content hash", () => {
    expect(() => parseContentHash("abcd")).toThrow(/32 bytes/);
  });

  it("clamps displayed scores", () => {
    expect(formatScore(1200)).toBe("1000 / 1000");
    expect(formatScore(-1)).toBe("0 / 1000");
  });
});
