export const AUTH_VERSION: string;
export const DEFAULT_AUTH_TTL_SECONDS: number;
export interface AuthChallenge {
  version: string;
  verifier: string;
  address: string;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}
export function authSigningMessage(challenge: AuthChallenge): string;
export function createAuthChallenge(input: {
  verifier: string;
  address: string;
  nowSeconds?: number;
  ttlSeconds?: number;
}): AuthChallenge;
export function normalizeSignedMessage(raw: unknown): Uint8Array;
export function verifyAuthSignature(input: {
  challenge: AuthChallenge;
  address: string;
  signature: Uint8Array;
  nowSeconds?: number;
  skewSeconds?: number;
}): { ok: true; message: string } | { ok: false; error: string };
