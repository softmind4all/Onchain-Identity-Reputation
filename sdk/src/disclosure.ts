/**
 * Selective disclosure for Onchain Identity credentials.
 *
 * ## Scheme (`oir.sd.v1`)
 *
 * Each credential claim is hashed as a salted leaf:
 *
 * ```text
 * leaf = sha256("oir.sd.v1" || 0x00 || "leaf" || 0x00 ||
 *               claim_name || 0x00 || canonical_json(value) || 0x00 ||
 *               salt[32])
 * ```
 *
 * Leaves are sorted by claim name and combined in a binary Merkle tree:
 *
 * ```text
 * node = sha256("oir.sd.v1" || 0x00 || "node" || 0x00 || left || right)
 * ```
 *
 * An odd node at a level is paired with itself (duplicate-last). The tree root
 * is bound to the immutable credential metadata:
 *
 * ```text
 * content_hash = sha256("oir.sd.v1" || 0x00 || "cred" || 0x00 ||
 *                       issuer || 0x00 || subject || 0x00 ||
 *                       credential_type || 0x00 || merkle_root)
 * ```
 *
 * `expires_at` is deliberately not bound: the credential registry can renew a
 * credential's expiry without changing `content_hash`, and verifiers always
 * read the current on-chain expiry/validity.
 *
 * A presentation discloses only the requested claims, their salts and Merkle
 * paths (opaque sibling hashes). The holding subject signs the SEP-53 message
 * over the domain-separated canonical presentation, which binds it to their
 * Stellar address. Verifiers issue a short-lived random challenge, consume it
 * once, check expiry and holder signature, recompute the Merkle root and
 * content hash, compare with on-chain state, and evaluate requested predicates.
 *
 * ## Security notes
 *
 * - This is hash-based selective disclosure, NOT a zero-knowledge proof and
 *   NOT BBS+. The verifier learns the disclosed claim values and that the
 *   credential was issued by the on-chain issuer to the holder's address.
 * - Unrevealed claims are hidden computationally (their salts are 32-byte
 *   CSPRNG values), but the credential metadata (issuer, subject, type,
 *   expiry, content hash) is public on chain.
 * - Salt values must never be written on chain. Store them with the off-chain
 *   credential document.
 * - Holder authentication uses SEP-53 (`Keypair.signMessage` / Freighter
 *   `signMessage`). A verifier must only accept a challenge it issued itself
 *   and must store/consume it atomically; `PresentationVerifier` provides an
 *   in-memory single-use store.
 */

import { Keypair } from "@stellar/stellar-sdk";

export const SELECTIVE_DISCLOSURE_DOMAIN = "oir.sd.v1";
export const PRESENTATION_VERSION = "oir.pres.v1";
export const CHALLENGE_VERSION = "oir.chal.v1";
export const DISCLOSURE_SALT_LENGTH = 32;
export const HASH_LENGTH = 32;
export const DEFAULT_CHALLENGE_TTL_SECONDS = 300;
export const MAX_PROOF_DEPTH = 32;

export type ClaimValue =
  | null
  | boolean
  | number
  | string
  | ClaimValue[]
  | { [key: string]: ClaimValue };

export interface SelectiveCredentialInput {
  issuer: string;
  subject: string;
  credentialType: string;
  claims: Record<string, ClaimValue>;
  /** Optional per-claim salts; omitted salts are generated. */
  salts?: Record<string, Uint8Array>;
}

export interface SelectiveCommitment {
  /** 32-byte value passed as `content_hash` to `credential-registry::issue`. */
  contentHash: Uint8Array;
  /** 32-byte Merkle root over the salted claim leaves. */
  merkleRoot: Uint8Array;
  /** Sorted claim names used as tree leaf order. */
  claimNames: string[];
  /** Salt per claim; keep off chain with the document. */
  salts: Record<string, Uint8Array>;
  /** Leaf hash per claim, exposed for auditing/testing. */
  leaves: Record<string, Uint8Array>;
}

export interface ProofChallenge {
  version: typeof CHALLENGE_VERSION;
  verifier: string;
  purpose: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

export interface MerkleStep {
  side: "left" | "right";
  hash: string;
}

export interface RevealedClaim {
  name: string;
  value: ClaimValue;
  salt: string;
  path: MerkleStep[];
}

export interface SelectivePresentation {
  version: typeof PRESENTATION_VERSION;
  credential: {
    issuer: string;
    subject: string;
    credentialType: string;
    contentHash: string;
  };
  disclosedClaims: RevealedClaim[];
  challenge: ProofChallenge;
  holder: {
    address: string;
    /** SEP-53 signature (hex, 64 bytes) over the signing message. */
    signature: string;
  };
}

export interface MessageSignerLike {
  publicKey(): string;
  signMessage(message: string): Promise<Uint8Array>;
}

export type DisclosureRequirement =
  | { claim: string; op: "exists" }
  | { claim: string; op: "equals"; value: ClaimValue }
  | { claim: string; op: "notEquals"; value: ClaimValue }
  | { claim: string; op: "in"; values: ClaimValue[] }
  | { claim: string; op: "gte"; value: number }
  | { claim: string; op: "lte"; value: number };

export interface RequirementResult {
  claim: string;
  op: DisclosureRequirement["op"];
  satisfied: boolean;
  reason?: string;
}

export interface OnChainCredentialState {
  contentHash: Uint8Array;
  valid: boolean;
  status?: string;
}

export interface VerifiedDisclosureResult {
  ok: boolean;
  errors: string[];
  subject?: string;
  credentialType?: string;
  /** Only the claims the holder chose to disclose. */
  disclosedClaims?: Record<string, ClaimValue>;
  requirementResults?: RequirementResult[];
}

export interface DisclosureCredentialReader {
  get(
    subject: string,
    credentialType: string
  ): Promise<{
    issuer: string;
    contentHash: Uint8Array;
    expiresAt: bigint;
  } | null>;
  verify(subject: string, credentialType: string): Promise<boolean>;
  isSuspended(issuer: string): Promise<boolean>;
}

/**
 * Build a `resolveCredential` callback for `PresentationVerifier` /
 * `verifySelectivePresentation` from an SDK `CredentialRegistryClient`.
 */
export function createCredentialResolver(reader: DisclosureCredentialReader): (query: {
  issuer: string;
  subject: string;
  credentialType: string;
}) => Promise<OnChainCredentialState | null> {
  return async (query) => {
    const credential = await reader.get(query.subject, query.credentialType);
    if (!credential) return null;
    const suspended = await reader.isSuspended(credential.issuer);
    if (suspended) {
      return {
        contentHash: credential.contentHash,
        valid: false,
        status: "issuer_suspended",
      };
    }
    const valid = await reader.verify(query.subject, query.credentialType);
    return {
      contentHash: credential.contentHash,
      valid: credential.issuer === query.issuer && valid,
      status: valid ? "valid" : "expired",
    };
  };
}

export interface ChallengeStore {
  save(challenge: ProofChallenge): Promise<void>;
  /**
   * Remove and return a stored challenge if it exists and has not expired at
   * `nowSeconds`; single-use.
   */
  consume(nonce: string, nowSeconds: number): Promise<ProofChallenge | null>;
}

export class InMemoryChallengeStore implements ChallengeStore {
  private readonly challenges = new Map<string, ProofChallenge>();

  async save(challenge: ProofChallenge): Promise<void> {
    this.challenges.set(challenge.nonce, challenge);
  }

  async consume(
    nonce: string,
    nowSeconds: number
  ): Promise<ProofChallenge | null> {
    const stored = this.challenges.get(nonce);
    this.challenges.delete(nonce);
    this.prune(nowSeconds);
    if (!stored) return null;
    if (nowSeconds >= stored.expiresAt) return null;
    return stored;
  }

  /** Number of stored (including possibly expired) challenges. */
  size(): number {
    return this.challenges.size;
  }

  private prune(nowSeconds: number): void {
    for (const [nonce, challenge] of this.challenges) {
      if (nowSeconds >= challenge.expiresAt) this.challenges.delete(nonce);
    }
  }
}

interface WebCryptoLike {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  subtle: {
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  };
}

function webcrypto(): WebCryptoLike {
  const candidate = (globalThis as unknown as { crypto?: WebCryptoLike }).crypto;
  if (!candidate?.subtle) {
    throw new Error(
      "Web Crypto is unavailable; use a runtime with globalThis.crypto (Node 20+ or a browser)"
    );
  }
  return candidate;
}

const encoder = new TextEncoder();
const SEPARATOR = new Uint8Array([0]);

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

async function sha256(parts: Uint8Array[]): Promise<Uint8Array> {
  const digest = await webcrypto().subtle.digest("SHA-256", concat(parts));
  return new Uint8Array(digest);
}

function utf8(value: string, field: string): Uint8Array {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return encoder.encode(value);
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

export function hexToBytes(value: string): Uint8Array {
  if (typeof value !== "string") throw new Error("hex value must be a string");
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {
    throw new Error("invalid hex string");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Deterministic canonical JSON: object keys sorted, no whitespace. */
export function canonicalJson(value: unknown): string {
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
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts = keys.map((key) => {
      const item = record[key];
      if (item === undefined || typeof item === "function") {
        throw new Error("canonical JSON does not allow undefined or functions");
      }
      return `${JSON.stringify(key)}:${canonicalJson(item)}`;
    });
    return `{${parts.join(",")}}`;
  }
  throw new Error(`unsupported claim value type: ${typeof value}`);
}

function randomSalt(): Uint8Array {
  const salt = new Uint8Array(DISCLOSURE_SALT_LENGTH);
  webcrypto().getRandomValues(salt);
  return salt;
}

function validateSalt(salt: Uint8Array, label = "salt"): Uint8Array {
  if (!(salt instanceof Uint8Array) || salt.length !== DISCLOSURE_SALT_LENGTH) {
    throw new Error(`${label} must be exactly ${DISCLOSURE_SALT_LENGTH} bytes`);
  }
  return salt;
}

function claimName(name: string): string {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("claim name must be a non-empty string");
  }
  if (name.includes("\u0000")) {
    throw new Error("claim name cannot contain NUL");
  }
  return name;
}

/** Leaf preimage for audit and independent verification. */
export function encodeLeafPreimage(
  name: string,
  value: ClaimValue,
  salt: Uint8Array
): Uint8Array {
  claimName(name);
  validateSalt(salt);
  return concat([
    encoder.encode(SELECTIVE_DISCLOSURE_DOMAIN),
    SEPARATOR,
    encoder.encode("leaf"),
    SEPARATOR,
    encoder.encode(name),
    SEPARATOR,
    encoder.encode(canonicalJson(value)),
    SEPARATOR,
    salt,
  ]);
}

async function hashLeaf(
  name: string,
  value: ClaimValue,
  salt: Uint8Array
): Promise<Uint8Array> {
  return sha256([encodeLeafPreimage(name, value, salt)]);
}

async function hashNode(left: Uint8Array, right: Uint8Array): Promise<Uint8Array> {
  return sha256([
    encoder.encode(SELECTIVE_DISCLOSURE_DOMAIN),
    SEPARATOR,
    encoder.encode("node"),
    SEPARATOR,
    left,
    right,
  ]);
}

/** Credential-commitment preimage for audit and independent verification. */
export function encodeSelectiveCredentialPreimage(input: {
  issuer: string;
  subject: string;
  credentialType: string;
  merkleRoot: Uint8Array;
}): Uint8Array {
  if (!(input.merkleRoot instanceof Uint8Array) || input.merkleRoot.length !== HASH_LENGTH) {
    throw new Error("merkleRoot must be exactly 32 bytes");
  }
  return concat([
    encoder.encode(SELECTIVE_DISCLOSURE_DOMAIN),
    SEPARATOR,
    encoder.encode("cred"),
    SEPARATOR,
    utf8(input.issuer, "issuer"),
    SEPARATOR,
    utf8(input.subject, "subject"),
    SEPARATOR,
    utf8(input.credentialType, "credentialType"),
    SEPARATOR,
    input.merkleRoot,
  ]);
}

async function buildLevels(leaves: Uint8Array[]): Promise<Uint8Array[][]> {
  if (leaves.length === 0) throw new Error("at least one claim is required");
  const levels: Uint8Array[][] = [leaves];
  let current = leaves;
  while (current.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(await hashNode(left, right));
    }
    levels.push(next);
    current = next;
  }
  return levels;
}

async function proofForIndex(
  leaves: Uint8Array[],
  index: number
): Promise<MerkleStep[]> {
  const levels = await buildLevels(leaves);
  const steps: MerkleStep[] = [];
  let idx = index;
  for (let level = 0; level < levels.length - 1; level += 1) {
    const current = levels[level];
    const isLeft = idx % 2 === 0;
    const siblingIndex = isLeft
      ? idx + 1 < current.length
        ? idx + 1
        : idx
      : idx - 1;
    steps.push({
      side: isLeft ? "right" : "left",
      hash: bytesToHex(current[siblingIndex]),
    });
    idx = Math.floor(idx / 2);
  }
  return steps;
}

/**
 * Build a salted Merkle commitment over credential claims. Supports the empty
 * claim set? No: at least one claim is required so the tree has a leaf.
 */
export async function buildSelectiveCommitment(
  input: SelectiveCredentialInput
): Promise<SelectiveCommitment> {
  const issuer = input.issuer;
  const subject = input.subject;
  const credentialType = input.credentialType;
  if (!issuer || !subject || !credentialType) {
    throw new Error("issuer, subject and credentialType are required");
  }
  if (!input.claims || typeof input.claims !== "object" || Array.isArray(input.claims)) {
    throw new Error("claims must be an object");
  }
  const claimNames = Object.keys(input.claims).map(claimName).sort();
  if (claimNames.length === 0) {
    throw new Error("at least one claim is required");
  }
  const salts: Record<string, Uint8Array> = {};
  const leaves: Record<string, Uint8Array> = {};
  const leafList: Uint8Array[] = [];
  for (const name of claimNames) {
    const provided = input.salts?.[name];
    const salt = provided ? validateSalt(provided, `salt for ${name}`) : randomSalt();
    const leaf = await hashLeaf(name, input.claims[name], salt);
    salts[name] = salt;
    leaves[name] = leaf;
    leafList.push(leaf);
  }
  const levels = await buildLevels(leafList);
  const merkleRoot = levels[levels.length - 1][0];
  const contentHash = await sha256([
    encodeSelectiveCredentialPreimage({
      issuer,
      subject,
      credentialType,
      merkleRoot,
    }),
  ]);
  return { contentHash, merkleRoot, claimNames, salts, leaves };
}

/** Create a random short-lived verifier challenge. */
export function createChallenge(input: {
  verifier: string;
  purpose: string;
  ttlSeconds?: number;
  nowSeconds?: number;
}): ProofChallenge {
  if (!input.verifier || !input.purpose) {
    throw new Error("verifier and purpose are required");
  }
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = input.ttlSeconds ?? DEFAULT_CHALLENGE_TTL_SECONDS;
  if (!Number.isFinite(ttl) || ttl <= 0 || !Number.isSafeInteger(Math.floor(ttl))) {
    throw new Error("ttlSeconds must be a positive integer");
  }
  const nonce = bytesToHex(randomSalt());
  return {
    version: CHALLENGE_VERSION,
    verifier: input.verifier,
    purpose: input.purpose,
    nonce,
    issuedAt: Math.floor(now),
    expiresAt: Math.floor(now + ttl),
  };
}

function validateChallengeShape(challenge: ProofChallenge): string[] {
  const errors: string[] = [];
  const value = challenge as unknown as Record<string, unknown> | undefined;
  if (!value || typeof value !== "object") return ["missing challenge"];
  if (value.version !== CHALLENGE_VERSION) errors.push("unsupported challenge version");
  if (typeof value.verifier !== "string" || !value.verifier) {
    errors.push("challenge verifier is missing");
  }
  if (typeof value.purpose !== "string" || !value.purpose) {
    errors.push("challenge purpose is missing");
  }
  if (typeof value.nonce !== "string" || !/^[0-9a-f]{64}$/i.test(value.nonce)) {
    errors.push("challenge nonce must be 32 bytes of hex");
  }
  if (
    typeof value.issuedAt !== "number" ||
    !Number.isFinite(value.issuedAt) ||
    typeof value.expiresAt !== "number" ||
    !Number.isFinite(value.expiresAt) ||
    value.expiresAt <= value.issuedAt
  ) {
    errors.push("challenge timestamps are invalid");
  }
  return errors;
}

/** Exact message signed by the holder (SEP-53). */
export function presentationSigningMessage(
  presentation: Pick<
    SelectivePresentation,
    "version" | "credential" | "disclosedClaims" | "challenge"
  >
): string {
  const body = {
    version: presentation.version,
    credential: presentation.credential,
    disclosedClaims: presentation.disclosedClaims,
    challenge: presentation.challenge,
  };
  return `${PRESENTATION_VERSION}\n${canonicalJson(body)}`;
}

/**
 * Create a holder-bound presentation disclosing only `disclose` claims.
 * `claims` must be the full claim set matching `commitment`.
 */
export async function createSelectivePresentation(input: {
  commitment: SelectiveCommitment;
  credential: {
    issuer: string;
    subject: string;
    credentialType: string;
  };
  claims: Record<string, ClaimValue>;
  disclose: string[];
  challenge: ProofChallenge;
  signer: MessageSignerLike;
}): Promise<SelectivePresentation> {
  const { commitment, credential, claims, challenge, signer } = input;
  const challengeErrors = validateChallengeShape(challenge);
  if (challengeErrors.length > 0) {
    throw new Error(challengeErrors.join("; "));
  }
  if (!claims || typeof claims !== "object") {
    throw new Error("claims must be an object");
  }
  const leafList: Uint8Array[] = [];
  for (const name of commitment.claimNames) {
    if (!(name in claims)) {
      throw new Error(`missing claim value for ${name}`);
    }
    const salt = validateSalt(commitment.salts[name], `salt for ${name}`);
    const leaf = await hashLeaf(name, claims[name], salt);
    if (!equalBytes(leaf, commitment.leaves[name] ?? new Uint8Array())) {
      throw new Error(`claim ${name} does not match commitment`);
    }
    leafList.push(leaf);
  }
  const disclosed = [...new Set(input.disclose)].sort();
  if (disclosed.length === 0) {
    throw new Error("disclose at least one claim");
  }
  const revealed: RevealedClaim[] = [];
  for (const name of disclosed) {
    const index = commitment.claimNames.indexOf(name);
    if (index < 0) throw new Error(`claim ${name} is not part of the commitment`);
    const path = await proofForIndex(leafList, index);
    revealed.push({
      name,
      value: claims[name],
      salt: bytesToHex(validateSalt(commitment.salts[name], `salt for ${name}`)),
      path,
    });
  }
  const holderAddress = signer.publicKey();
  if (holderAddress !== credential.subject) {
    throw new Error(
      "holder signer must be the credential subject to bind the presentation"
    );
  }
  const contentHash = bytesToHex(commitment.contentHash);
  const body: Pick<
    SelectivePresentation,
    "version" | "credential" | "disclosedClaims" | "challenge"
  > = {
    version: PRESENTATION_VERSION,
    credential: {
      issuer: credential.issuer,
      subject: credential.subject,
      credentialType: credential.credentialType,
      contentHash,
    },
    disclosedClaims: revealed,
    challenge,
  };
  const signature = await signer.signMessage(presentationSigningMessage(body));
  if (!(signature instanceof Uint8Array) || signature.length !== 64) {
    throw new Error("holder signature must be 64 bytes");
  }
  return {
    ...body,
    holder: { address: holderAddress, signature: bytesToHex(signature) },
  };
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Verify a SEP-53 message signature against a Stellar address. */
export function verifySep53Signature(
  address: string,
  message: string,
  signature: Uint8Array
): boolean {
  try {
    if (
      typeof address !== "string" ||
      typeof message !== "string" ||
      !(signature instanceof Uint8Array) ||
      signature.length !== 64
    ) {
      return false;
    }
    return Keypair.fromPublicKey(address).verifyMessage(message, signature);
  } catch {
    return false;
  }
}

/** Verify the SEP-53 holder signature on a presentation. */
export function verifyHolderSignature(
  presentation: SelectivePresentation
): boolean {
  try {
    if (
      !presentation?.holder ||
      typeof presentation.holder.address !== "string" ||
      typeof presentation.holder.signature !== "string"
    ) {
      return false;
    }
    const signature = hexToBytes(presentation.holder.signature);
    if (signature.length !== 64) return false;
    const keypair = Keypair.fromPublicKey(presentation.holder.address);
    return keypair.verifyMessage(
      presentationSigningMessage(presentation),
      signature
    );
  } catch {
    return false;
  }
}

export function evaluateRequirements(
  disclosed: Record<string, ClaimValue>,
  requirements: DisclosureRequirement[]
): RequirementResult[] {
  return requirements.map((requirement) => {
    const has = Object.prototype.hasOwnProperty.call(disclosed, requirement.claim);
    const value = disclosed[requirement.claim];
    if (!has) {
      return {
        claim: requirement.claim,
        op: requirement.op,
        satisfied: false,
        reason: "claim was not disclosed",
      };
    }
    switch (requirement.op) {
      case "exists":
        return {
          claim: requirement.claim,
          op: requirement.op,
          satisfied: value !== null && value !== undefined,
          reason: value === null ? "claim is null" : undefined,
        };
      case "equals":
        return {
          claim: requirement.claim,
          op: requirement.op,
          satisfied: canonicalJson(value) === canonicalJson(requirement.value),
        };
      case "notEquals":
        return {
          claim: requirement.claim,
          op: requirement.op,
          satisfied: canonicalJson(value) !== canonicalJson(requirement.value),
        };
      case "in":
        return {
          claim: requirement.claim,
          op: requirement.op,
          satisfied: requirement.values.some(
            (candidate) => canonicalJson(candidate) === canonicalJson(value)
          ),
        };
      case "gte":
      case "lte": {
        const ok =
          typeof value === "number" &&
          Number.isFinite(value) &&
          typeof requirement.value === "number" &&
          Number.isFinite(requirement.value);
        if (!ok) {
          return {
            claim: requirement.claim,
            op: requirement.op,
            satisfied: false,
            reason: "claim and requirement must be finite numbers",
          };
        }
        return {
          claim: requirement.claim,
          op: requirement.op,
          satisfied:
            requirement.op === "gte"
              ? value >= requirement.value
              : value <= requirement.value,
        };
      }
      default: {
        const unknown = requirement as unknown as {
          claim: string;
          op: DisclosureRequirement["op"];
        };
        return {
          claim: unknown.claim,
          op: unknown.op,
          satisfied: false,
          reason: "unsupported requirement operator",
        };
      }
    }
  });
}

function failure(errors: string[]): VerifiedDisclosureResult {
  return { ok: false, errors };
}

/**
 * Stateless verification of a selective presentation.
 *
 * The caller MUST supply single-use challenge handling (or use
 * `PresentationVerifier`); this function checks expiry, holder binding,
 * Merkle proofs, on-chain credential state and requirements.
 */
export async function verifySelectivePresentation(input: {
  presentation: SelectivePresentation;
  requirements: DisclosureRequirement[];
  resolveCredential: (query: {
    issuer: string;
    subject: string;
    credentialType: string;
  }) => Promise<OnChainCredentialState | null>;
  nowSeconds?: number;
}): Promise<VerifiedDisclosureResult> {
  const { presentation, requirements, resolveCredential } = input;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const errors: string[] = [];
  if (!presentation || presentation.version !== PRESENTATION_VERSION) {
    return failure(["unsupported presentation version"]);
  }
  errors.push(...validateChallengeShape(presentation.challenge));
  if (!presentation.credential) return failure(["missing credential metadata"]);
  const { issuer, subject, credentialType, contentHash } = presentation.credential;
  if (!issuer || !subject || !credentialType) {
    errors.push("credential metadata is incomplete");
  }
  if (!presentation.holder) {
    errors.push("missing holder signature");
  } else if (presentation.holder.address !== subject) {
    errors.push("holder address does not match credential subject");
  }
  const challenge = presentation.challenge;
  if (
    challenge &&
    typeof challenge.expiresAt === "number" &&
    now >= challenge.expiresAt
  ) {
    errors.push("challenge expired");
  }
  if (
    challenge &&
    typeof challenge.issuedAt === "number" &&
    now < challenge.issuedAt
  ) {
    errors.push("challenge is not yet valid");
  }
  if (errors.length > 0) return failure(errors);

  if (!verifyHolderSignature(presentation)) {
    errors.push("invalid holder signature");
  }

  const disclosedClaims = presentation.disclosedClaims;
  if (!Array.isArray(disclosedClaims) || disclosedClaims.length === 0) {
    return failure(["presentation discloses no claims"]);
  }
  const disclosed: Record<string, ClaimValue> = {};
  let expectedRoot: Uint8Array | null = null;
  for (const claim of disclosedClaims) {
    if (
      !claim ||
      typeof claim.name !== "string" ||
      !claim.name ||
      Object.prototype.hasOwnProperty.call(disclosed, claim.name)
    ) {
      errors.push("invalid or duplicate disclosed claim");
      continue;
    }
    let salt: Uint8Array;
    try {
      salt = hexToBytes(claim.salt);
      if (salt.length !== DISCLOSURE_SALT_LENGTH) {
        throw new Error("salt length");
      }
    } catch {
      errors.push(`invalid salt for claim ${claim.name}`);
      continue;
    }
    if (
      !Array.isArray(claim.path) ||
      claim.path.length > MAX_PROOF_DEPTH
    ) {
      errors.push(`invalid proof path for claim ${claim.name}`);
      continue;
    }
    let current: Uint8Array;
    try {
      current = await hashLeaf(claim.name, claim.value, salt);
    } catch {
      errors.push(`invalid claim value for ${claim.name}`);
      continue;
    }
    let pathOk = true;
    for (const step of claim.path) {
      if (
        !step ||
        (step.side !== "left" && step.side !== "right") ||
        typeof step.hash !== "string"
      ) {
        pathOk = false;
        break;
      }
      let sibling: Uint8Array;
      try {
        sibling = hexToBytes(step.hash);
        if (sibling.length !== HASH_LENGTH) throw new Error("length");
      } catch {
        pathOk = false;
        break;
      }
      current =
        step.side === "left"
          ? await hashNode(sibling, current)
          : await hashNode(current, sibling);
    }
    if (!pathOk) {
      errors.push(`invalid proof path for claim ${claim.name}`);
      continue;
    }
    if (expectedRoot === null) {
      expectedRoot = current;
    } else if (!equalBytes(expectedRoot, current)) {
      errors.push("disclosed claims do not share one Merkle root");
    }
    disclosed[claim.name] = claim.value;
  }
  if (errors.length > 0 || expectedRoot === null) {
    return failure(errors.length > 0 ? errors : ["no valid claims"]);
  }
  const expectedContentHash = await sha256([
    encodeSelectiveCredentialPreimage({
      issuer,
      subject,
      credentialType,
      merkleRoot: expectedRoot,
    }),
  ]);
  let presentedHash: Uint8Array;
  try {
    presentedHash = hexToBytes(contentHash);
  } catch {
    return failure(["invalid credential content hash"]);
  }
  if (!equalBytes(presentedHash, expectedContentHash)) {
    errors.push("credential commitment does not match disclosed claims");
  }
  if (errors.length > 0) return failure(errors);

  let onChain: OnChainCredentialState | null;
  try {
    onChain = await resolveCredential({ issuer, subject, credentialType });
  } catch (err) {
    return failure([
      `credential resolver failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
    ]);
  }
  if (!onChain) {
    return failure(["credential not found on chain"]);
  }
  if (!onChain.valid) {
    errors.push(
      `credential is not valid${
        onChain.status ? ` (${onChain.status})` : ""
      }`
    );
  }
  if (!equalBytes(onChain.contentHash, expectedContentHash)) {
    errors.push("on-chain content hash does not match the presentation");
  }
  const requirementResults = evaluateRequirements(disclosed, requirements);
  for (const result of requirementResults) {
    if (!result.satisfied) {
      errors.push(
        `requirement not satisfied: ${result.claim} ${result.op}${
          result.reason ? ` (${result.reason})` : ""
        }`
      );
    }
  }
  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      subject,
      credentialType,
      disclosedClaims: disclosed,
      requirementResults,
    };
  }
  return {
    ok: true,
    errors: [],
    subject,
    credentialType,
    disclosedClaims: disclosed,
    requirementResults,
  };
}

export interface PresentationVerifierOptions {
  /** Verifier identity (for example an origin or service name). */
  verifier: string;
  resolveCredential: (query: {
    issuer: string;
    subject: string;
    credentialType: string;
  }) => Promise<OnChainCredentialState | null>;
  store?: ChallengeStore;
  nowSeconds?: () => number;
  skewSeconds?: number;
  defaultChallengeTtlSeconds?: number;
}

/**
 * Stateful verifier that issues single-use challenges and consumes them on
 * verification. Use one challenge per presentation; failed verification still
 * burns the challenge, so a fresh challenge is required for a retry.
 */
export class PresentationVerifier {
  readonly store: ChallengeStore;
  private readonly verifier: string;
  private readonly resolveCredential: PresentationVerifierOptions["resolveCredential"];
  private readonly now: () => number;
  private readonly skewSeconds: number;
  private readonly defaultTtl: number;

  constructor(options: PresentationVerifierOptions) {
    if (!options.verifier) throw new Error("verifier is required");
    this.verifier = options.verifier;
    this.resolveCredential = options.resolveCredential;
    this.store = options.store ?? new InMemoryChallengeStore();
    this.now = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    this.skewSeconds = options.skewSeconds ?? 0;
    this.defaultTtl =
      options.defaultChallengeTtlSeconds ?? DEFAULT_CHALLENGE_TTL_SECONDS;
  }

  async issueChallenge(input: {
    purpose: string;
    ttlSeconds?: number;
  }): Promise<ProofChallenge> {
    const challenge = createChallenge({
      verifier: this.verifier,
      purpose: input.purpose,
      ttlSeconds: input.ttlSeconds ?? this.defaultTtl,
      nowSeconds: this.now(),
    });
    await this.store.save(challenge);
    return challenge;
  }

  async verify(
    presentation: SelectivePresentation,
    requirements: DisclosureRequirement[]
  ): Promise<VerifiedDisclosureResult> {
    const now = this.now();
    const challenge = presentation?.challenge;
    const shapeErrors = validateChallengeShape(challenge);
    if (shapeErrors.length > 0) return failure(shapeErrors);
    if (challenge.verifier !== this.verifier) {
      return failure(["challenge verifier mismatch"]);
    }
    if (now + this.skewSeconds < challenge.issuedAt) {
      return failure(["challenge is not yet valid"]);
    }
    if (now >= challenge.expiresAt) {
      await this.store.consume(challenge.nonce, now);
      return failure(["challenge expired"]);
    }
    const stored = await this.store.consume(challenge.nonce, now);
    if (!stored) {
      return failure(["challenge unknown, expired or already used"]);
    }
    if (
      stored.verifier !== challenge.verifier ||
      stored.purpose !== challenge.purpose ||
      stored.issuedAt !== challenge.issuedAt ||
      stored.expiresAt !== challenge.expiresAt
    ) {
      return failure(["challenge does not match the issued challenge"]);
    }
    return verifySelectivePresentation({
      presentation,
      requirements,
      resolveCredential: this.resolveCredential,
      nowSeconds: now,
    });
  }
}
