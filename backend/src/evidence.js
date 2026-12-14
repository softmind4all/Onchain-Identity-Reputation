/**
 * Canonical evidence bundles for oracle submissions.
 *
 * The on-chain contract stores a 32-byte evidence hash and a bounded URI. The
 * digest is `sha256(canonicalJson(bundle))` where object keys are sorted and
 * no whitespace is emitted, so an independent verifier can recompute the hash
 * from the bundle returned with the submission response.
 */

import { createHash } from "node:crypto";

export const EVIDENCE_VERSION = "oir.evidence.v1";

/** Deterministic JSON serialization: sorted object keys, no whitespace. */
export function canonicalJson(value) {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("canonical JSON does not allow non-finite numbers");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  throw new Error(`unsupported evidence value type: ${typeof value}`);
}

/** SHA-256 hex digest of an evidence bundle's canonical JSON. */
export function evidenceDigest(bundle) {
  return createHash("sha256")
    .update(canonicalJson(bundle), "utf8")
    .digest("hex");
}

/**
 * Build the evidence bundle for one scored submission.
 * `computedAt` is an ISO timestamp; pass a fixed value in tests.
 */
export function buildEvidenceBundle({ address, signals, breakdown, diagnostics }, computedAt = new Date()) {
  if (!address || typeof address !== "string") {
    throw new Error("address is required");
  }
  if (!signals || typeof signals !== "object") {
    throw new Error("signals are required");
  }
  return {
    version: EVIDENCE_VERSION,
    address,
    signals,
    breakdown: breakdown ?? null,
    diagnostics: diagnostics ?? null,
    computedAt:
      computedAt instanceof Date ? computedAt.toISOString() : String(computedAt),
  };
}

/** Hash a bundle for on-chain submission. Returns hex and 32-byte buffer. */
export function hashEvidenceBundle(bundle) {
  const hex = evidenceDigest(bundle);
  return {
    hex,
    hash: Buffer.from(hex, "hex"),
    uri: `urn:sha256:${hex}`,
  };
}
