/**
 * Salted, domain-separated credential commitments.
 *
 * `credential-registry::issue` only checks that `content_hash` is exactly 32
 * bytes. A bare `SHA-256(document)` therefore lets anyone who can guess the
 * document confirm it on chain, and makes two subjects with the same document
 * linkable. Issuers SHOULD store the value produced here instead.
 *
 * ## Preimage (version `oir.v1`)
 *
 * ```text
 * sha256(
 *   "oir.v1" || 0x00 ||
 *   issuer_utf8 || 0x00 ||
 *   subject_utf8 || 0x00 ||
 *   credential_type_utf8 || 0x00 ||
 *   expires_at_u64_be || 0x00 ||
 *   salt[32] || 0x00 ||
 *   canonical_document_bytes
 * )
 * ```
 *
 * Every variable-length field is length-unambiguous because the fixed domain
 * prefix, the fixed-width expiry, the fixed-width salt, and the separators
 * determine the layout. `canonical_document_bytes` is whatever the issuer
 * defines as canonical (for example a JCS/RFC-8785 JSON encoding); this helper
 * hashes it verbatim and does not parse or reorder it.
 *
 * The salt MUST be stored with the off-chain document and MUST NOT be written
 * on chain. Losing it makes the credential unverifiable; leaking it weakens the
 * anti-dictionary property but does not let a third party forge the on-chain
 * value (they still cannot rewrite the credential).
 *
 * Uses the Web Crypto API via `globalThis.crypto`, so the same module works in
 * browsers and Node 20+, and pulls no Node-only crypto into the browser bundle.
 */

export const COMMITMENT_DOMAIN = "oir.v1";
export const SALT_LENGTH = 32;
export const COMMITMENT_LENGTH = 32;

export interface CredentialCommitmentInput {
  /** Issuer's Stellar account address (`G...`). */
  issuer: string;
  /** Subject's Stellar account address (`G...`). */
  subject: string;
  /** Credential type, e.g. `"KYC"`. */
  credentialType: string;
  /** Unix expiry in seconds; `0` means no expiry. */
  expiresAt: bigint | number;
  /** Canonical off-chain document bytes (or a UTF-8 string). */
  document: Uint8Array | string;
  /** 32-byte salt. Omit to generate a fresh one. */
  salt?: Uint8Array;
}

export interface CredentialCommitment {
  /** 32-byte value to pass as `content_hash` to `issue()`. */
  commitment: Uint8Array;
  /** The salt used. Keep it with the off-chain document. */
  salt: Uint8Array;
  /** Exact bytes that were hashed, for audit and debugging. */
  preimage: Uint8Array;
}

interface WebCryptoLike {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  subtle: {
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  };
}

function webcrypto(): WebCryptoLike {
  const candidate = (globalThis as unknown as { crypto?: WebCryptoLike })
    .crypto;
  if (!candidate?.subtle) {
    throw new Error(
      "Web Crypto is unavailable; use a runtime with globalThis.crypto (Node 20+ or a browser)"
    );
  }
  return candidate;
}

const encoder = new TextEncoder();
const SEPARATOR = new Uint8Array([0]);

function utf8(value: string, field: string): Uint8Array {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return encoder.encode(value);
}

function u64be(value: bigint | number): Uint8Array {
  const asBigInt = typeof value === "bigint" ? value : BigInt(value);
  if (asBigInt < 0n || asBigInt > 0xffff_ffff_ffff_ffffn) {
    throw new Error(`expiresAt is out of u64 range: ${value}`);
  }
  const out = new Uint8Array(8);
  let rest = asBigInt;
  for (let i = 7; i >= 0; i -= 1) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

function documentBytes(document: Uint8Array | string): Uint8Array {
  if (typeof document === "string") return encoder.encode(document);
  if (document instanceof Uint8Array) return document;
  throw new Error("document must be a Uint8Array or a string");
}

function validateSalt(salt: Uint8Array): Uint8Array {
  if (!(salt instanceof Uint8Array) || salt.length !== SALT_LENGTH) {
    throw new Error(`salt must be exactly ${SALT_LENGTH} bytes`);
  }
  return salt;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Generate a 32-byte CSPRNG salt. */
export function generateSalt(): Uint8Array {
  const salt = new Uint8Array(SALT_LENGTH);
  webcrypto().getRandomValues(salt);
  return salt;
}

/**
 * Encode the exact `oir.v1` preimage. Exported so an independent verifier can
 * reproduce the commitment byte-for-byte.
 */
export function encodeCommitmentPreimage(
  input: CredentialCommitmentInput & { salt: Uint8Array }
): Uint8Array {
  const salt = validateSalt(input.salt);
  return concat([
    encoder.encode(COMMITMENT_DOMAIN),
    SEPARATOR,
    utf8(input.issuer, "issuer"),
    SEPARATOR,
    utf8(input.subject, "subject"),
    SEPARATOR,
    utf8(input.credentialType, "credentialType"),
    SEPARATOR,
    u64be(input.expiresAt),
    SEPARATOR,
    salt,
    SEPARATOR,
    documentBytes(input.document),
  ]);
}

/**
 * Build a salted, domain-separated 32-byte commitment suitable for
 * `credential-registry::issue(..., contentHash, ...)`.
 *
 * A salt is generated when one is not supplied. Persist the returned `salt`
 * with the off-chain document; it is required to verify the credential later.
 */
export async function buildCredentialCommitment(
  input: CredentialCommitmentInput
): Promise<CredentialCommitment> {
  const salt = input.salt ? validateSalt(input.salt) : generateSalt();
  const preimage = encodeCommitmentPreimage({ ...input, salt });
  const digest = await webcrypto().subtle.digest("SHA-256", preimage);
  return { commitment: new Uint8Array(digest), salt, preimage };
}

/**
 * Recompute a commitment and compare it with the value stored on chain.
 * The comparison is length- and content-constant-time to avoid leaking a
 * matching prefix to a caller who can time it.
 */
export async function verifyCredentialCommitment(
  input: CredentialCommitmentInput & { salt: Uint8Array },
  expected: Uint8Array
): Promise<boolean> {
  if (!(expected instanceof Uint8Array) || expected.length !== COMMITMENT_LENGTH) {
    return false;
  }
  const { commitment } = await buildCredentialCommitment(input);
  let diff = 0;
  for (let i = 0; i < COMMITMENT_LENGTH; i += 1) {
    diff |= commitment[i] ^ expected[i];
  }
  return diff === 0;
}
