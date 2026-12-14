import { verifySep53Signature } from "@stellar-identity/sdk/browser";

export const AUTH_VERSION = "lending.auth.v1";
export const DEFAULT_AUTH_TTL_SECONDS = 300;

function randomNonceHex() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function authSigningMessage(challenge) {
  return `${AUTH_VERSION}\n${JSON.stringify({
    version: challenge.version,
    verifier: challenge.verifier,
    address: challenge.address,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    expiresAt: challenge.expiresAt,
  })}`;
}

export function createAuthChallenge({
  verifier,
  address,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = DEFAULT_AUTH_TTL_SECONDS,
}) {
  if (!verifier) throw new Error("verifier is required");
  if (!address) throw new Error("address is required");
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error("ttlSeconds must be a positive integer");
  }
  return {
    version: AUTH_VERSION,
    verifier,
    address,
    nonce: randomNonceHex(),
    issuedAt: nowSeconds,
    expiresAt: nowSeconds + ttlSeconds,
  };
}

/**
 * Normalize the signature returned by Freighter's `signMessage`.
 * Freighter versions return a Buffer, base64 string, or serialized Buffer.
 */
export function normalizeSignedMessage(raw) {
  if (raw == null) throw new Error("wallet returned no signature");
  if (raw instanceof Uint8Array) return new Uint8Array(raw);
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^[0-9a-fA-F]{128}$/.test(trimmed)) {
      return new Uint8Array(
        trimmed.match(/.{2}/g).map((pair) => parseInt(pair, 16))
      );
    }
    const binary = atob(trimmed);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }
  if (typeof raw === "object" && Array.isArray(raw.data)) {
    return Uint8Array.from(raw.data);
  }
  throw new Error("unsupported wallet signature format");
}

export function verifyAuthSignature({
  challenge,
  address,
  signature,
  nowSeconds = Math.floor(Date.now() / 1000),
  skewSeconds = 0,
}) {
  if (!challenge || challenge.version !== AUTH_VERSION) {
    return { ok: false, error: "unsupported authentication challenge" };
  }
  if (!address || challenge.address !== address) {
    return { ok: false, error: "challenge address mismatch" };
  }
  if (nowSeconds + skewSeconds < challenge.issuedAt) {
    return { ok: false, error: "challenge is not yet valid" };
  }
  if (nowSeconds >= challenge.expiresAt) {
    return { ok: false, error: "challenge expired" };
  }
  if (!(signature instanceof Uint8Array) || signature.length !== 64) {
    return { ok: false, error: "wallet signature must be 64 bytes" };
  }
  const ok = verifySep53Signature(
    address,
    authSigningMessage(challenge),
    signature
  );
  return ok
    ? { ok: true, message: authSigningMessage(challenge) }
    : { ok: false, error: "wallet signature did not verify" };
}
