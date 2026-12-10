import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { SorobanClientBase, type TransactionSigner } from "./client-base";
import type { Credential, StellarIdentityConfig } from "./types";

/**
 * Client for the credential-registry Soroban contract.
 */
export class CredentialRegistryClient extends SorobanClientBase {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.credentialRegistry);
  }

  /**
   * Returns true if the credential exists and has not expired.
   */
  async verify(subject: string, credentialType: string): Promise<boolean> {
    return this.simulateRead<boolean>(
      "verify",
      [
        new Address(subject).toScVal(),
        nativeToScVal(credentialType, { type: "string" }),
      ],
      subject
    );
  }

  /**
   * Fetch full credential data.
   */
  async get(subject: string, credentialType: string): Promise<Credential> {
    const raw = await this.simulateRead<{
      issuer: string;
      subject: string;
      credential_type: string;
      content_hash: Uint8Array;
      issued_at: bigint | number;
      expires_at: bigint | number;
    }>(
      "get",
      [
        new Address(subject).toScVal(),
        nativeToScVal(credentialType, { type: "string" }),
      ],
      subject
    );
    return {
      issuer: raw.issuer,
      subject: raw.subject,
      credentialType: raw.credential_type,
      contentHash: raw.content_hash,
      issuedAt: BigInt(raw.issued_at),
      expiresAt: BigInt(raw.expires_at),
    };
  }

  /**
   * Returns the count of currently active (non-expired) credentials for `subject`.
   */
  async activeCount(subject: string): Promise<number> {
    return this.simulateRead<number>(
      "active_count",
      [new Address(subject).toScVal()],
      subject
    );
  }

  /**
   * Issue a credential. Requires whitelisted issuer signer.
   */
  async issue(
    signer: TransactionSigner,
    subject: string,
    credentialType: string,
    contentHash: Uint8Array,
    expiresAt: bigint = 0n
  ): Promise<string> {
    const issuerPub =
      "publicKey" in signer && typeof signer.publicKey === "string"
        ? signer.publicKey
        : (signer as { publicKey(): string }).publicKey();

    return this.submitWrite(signer, "issue", [
      new Address(issuerPub).toScVal(),
      new Address(subject).toScVal(),
      nativeToScVal(credentialType, { type: "string" }),
      nativeToScVal(Buffer.from(contentHash), { type: "bytes" }),
      nativeToScVal(expiresAt, { type: "u64" }),
    ]);
  }

  /**
   * Revoke a credential. Requires original issuer or admin signer.
   */
  async revoke(
    signer: TransactionSigner,
    subject: string,
    credentialType: string
  ): Promise<string> {
    const callerPub =
      "publicKey" in signer && typeof signer.publicKey === "string"
        ? signer.publicKey
        : (signer as { publicKey(): string }).publicKey();

    return this.submitWrite(signer, "revoke", [
      new Address(callerPub).toScVal(),
      new Address(subject).toScVal(),
      nativeToScVal(credentialType, { type: "string" }),
    ]);
  }

  /**
   * Verify a salted, domain-separated commitment for an active credential.
   */
  async verifyCommitment(
    subject: string,
    credentialType: string,
    salt: Uint8Array,
    payloadHash: Uint8Array
  ): Promise<boolean> {
    return this.simulateRead<boolean>(
      "verify_commitment",
      [
        new Address(subject).toScVal(),
        nativeToScVal(credentialType, { type: "string" }),
        nativeToScVal(Buffer.from(salt), { type: "bytes" }),
        nativeToScVal(Buffer.from(payloadHash), { type: "bytes" }),
      ],
      subject
    );
  }

  /**
   * Extend persistent TTL for a credential and its subject type index.
   */
  async extendCredentialTtl(
    signer: TransactionSigner,
    subject: string,
    credentialType: string
  ): Promise<string> {
    return this.submitWrite(signer, "extend_credential_ttl", [
      new Address(subject).toScVal(),
      nativeToScVal(credentialType, { type: "string" }),
    ]);
  }
}
