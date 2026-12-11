// Import the commitment-only subpath: the browser entry pulls in the contract
// clients and therefore the Stellar SDK, which a commitment helper does not
// need (and which is not transformable in the jsdom test environment).
import {
  buildCredentialCommitment,
  type CredentialCommitment,
} from "@stellar-identity/sdk/commitment";

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export interface SaltedCommitmentInput {
  issuer: string;
  subject: string;
  credentialType: string;
  /** Unix expiry in seconds; 0 means no expiry. */
  expiresAt: bigint;
  /** Canonical off-chain credential document. */
  document: string;
  /** Optional fixed 32-byte salt (tests/verification); generated if omitted. */
  salt?: Uint8Array;
}

export interface SaltedCommitmentHex {
  commitmentHex: string;
  saltHex: string;
}

/**
 * Build the `oir.v1` salted, domain-separated commitment the registry expects
 * as `content_hash`. The salt must be stored with the off-chain document and
 * must never be submitted on chain.
 */
export async function buildSaltedCommitmentHex(
  input: SaltedCommitmentInput
): Promise<SaltedCommitmentHex> {
  const result: CredentialCommitment = await buildCredentialCommitment({
    issuer: input.issuer.trim(),
    subject: input.subject.trim(),
    credentialType: input.credentialType.trim(),
    expiresAt: input.expiresAt,
    document: input.document,
    ...(input.salt ? { salt: input.salt } : {}),
  });
  return {
    commitmentHex: bytesToHex(result.commitment),
    saltHex: bytesToHex(result.salt),
  };
}
