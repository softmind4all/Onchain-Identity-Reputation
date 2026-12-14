import { describe, expect, test } from "@jest/globals";
import {
  EVIDENCE_VERSION,
  buildEvidenceBundle,
  canonicalJson,
  evidenceDigest,
  hashEvidenceBundle,
} from "../src/evidence.js";

const ADDRESS = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

describe("evidence bundles", () => {
  const scored = {
    txVolume: 10,
    credentialCount: 50,
    governanceVotes: 5,
    accountAgeDays: 20,
    defiInteractions: 0,
  };

  test("canonical JSON is deterministic across key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [true, null], c: "x" } })).toBe(
      '{"a":{"c":"x","d":[true,null]},"b":1}'
    );
    expect(canonicalJson({ a: undefined, b: 2 })).toBe('{"b":2}');
    expect(() => canonicalJson(Number.NaN)).toThrow(/non-finite/);
    expect(() => canonicalJson(() => 1)).toThrow(/unsupported/);
  });

  test("builds a deterministic bundle and 32-byte hash", () => {
    const bundle = buildEvidenceBundle(
      {
        address: ADDRESS,
        signals: scored,
        breakdown: { txVolume: { score: 10 } },
        diagnostics: { transactionsScored: 3 },
      },
      new Date("2026-01-02T03:04:05.000Z")
    );
    expect(bundle).toEqual({
      version: EVIDENCE_VERSION,
      address: ADDRESS,
      signals: scored,
      breakdown: { txVolume: { score: 10 } },
      diagnostics: { transactionsScored: 3 },
      computedAt: "2026-01-02T03:04:05.000Z",
    });
    const first = hashEvidenceBundle(bundle);
    const second = hashEvidenceBundle(
      JSON.parse(JSON.stringify(bundle))
    );
    expect(first.hex).toMatch(/^[0-9a-f]{64}$/);
    expect(first.hex).toBe(second.hex);
    expect(first.hash).toHaveLength(32);
    expect(first.uri).toBe(`urn:sha256:${first.hex}`);
    expect(evidenceDigest(bundle)).toBe(first.hex);
  });

  test("rejects missing address or signals", () => {
    expect(() => buildEvidenceBundle({ signals: scored })).toThrow(/address/);
    expect(() => buildEvidenceBundle({ address: ADDRESS })).toThrow(/signals/);
  });
});
