import {
  DEFAULT_TTL_EXTEND_TO,
  SorobanContractClient,
} from "./client";
import { toCredential } from "./convert";
import type { SignerLike } from "./signer";
import type {
  Credential,
  CredentialStatusResult,
  StellarIdentityConfig,
  TransactionResult,
} from "./types";

/**
 * Client for the credential-registry Soroban contract.
 *
 * ## Usage
 * ```ts
 * const client = new CredentialRegistryClient(config);
 * const isValid = await client.verify("G...", "KYC");
 * ```
 */
export class CredentialRegistryClient extends SorobanContractClient {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.credentialRegistry);
  }

  async initialize(
    signer: SignerLike,
    admin: string
  ): Promise<TransactionResult> {
    return this.submit("initialize", [this.addressArg(admin)], signer);
  }

  /** Contract ABI version (2 adds renewal, suspension and type enumeration). */
  async version(): Promise<number> {
    return this.simulate<number>("version");
  }

  async addIssuer(
    signer: SignerLike,
    issuer: string
  ): Promise<TransactionResult> {
    return this.submit("add_issuer", [this.addressArg(issuer)], signer);
  }

  async removeIssuer(
    signer: SignerLike,
    issuer: string
  ): Promise<TransactionResult> {
    return this.submit("remove_issuer", [this.addressArg(issuer)], signer);
  }

  async isIssuer(issuer: string): Promise<boolean> {
    return this.simulate<boolean>("is_issuer", [this.addressArg(issuer)]);
  }

  /** Suspend a whitelisted issuer. Admin only. */
  async suspendIssuer(
    signer: SignerLike,
    issuer: string
  ): Promise<TransactionResult> {
    return this.submit("suspend_issuer", [this.addressArg(issuer)], signer);
  }

  /** Resume a suspended issuer. Admin only. */
  async resumeIssuer(
    signer: SignerLike,
    issuer: string
  ): Promise<TransactionResult> {
    return this.submit("resume_issuer", [this.addressArg(issuer)], signer);
  }

  /** Returns true if the issuer is suspended. */
  async isSuspended(issuer: string): Promise<boolean> {
    return this.simulate<boolean>("is_suspended", [this.addressArg(issuer)]);
  }

  /**
   * Enumerate credential types currently stored for a subject (including
   * expired ones). Requires credential-registry ABI v2 or later; older
   * deployments do not have this getter and callers can fall back to
   * `discoverCredentialTypes`.
   */
  async credentialTypes(subject: string): Promise<string[]> {
    const raw = await this.simulate<unknown>("credential_types", [
      this.addressArg(subject),
    ]);
    return Array.isArray(raw) ? raw.map(String) : [];
  }

  /** Extend or clear the expiry. Only the issuing issuer may renew. */
  async renew(
    signer: SignerLike,
    issuer: string,
    subject: string,
    credentialType: string,
    newExpiresAt: bigint | number
  ): Promise<TransactionResult> {
    return this.submit(
      "renew",
      [
        this.addressArg(issuer),
        this.addressArg(subject),
        this.stringArg(credentialType),
        this.u64Arg(newExpiresAt),
      ],
      signer
    );
  }

  /**
   * Extend the stored TTL of a subject's credential entries with a real
   * `extendFootprintTtl` transaction.
   *
   * Without `credentialType` the footprint comes from `credential_count`
   * (subject index). With `credentialType` it comes from `get` (that
   * credential key). Requires a funded signer.
   */
  async extendTtl(
    signer: SignerLike,
    subject: string,
    credentialType?: string,
    extendTo = DEFAULT_TTL_EXTEND_TO
  ): Promise<TransactionResult> {
    if (credentialType === undefined) {
      return this.extendFootprintTtl(
        signer,
        "credential_count",
        [this.addressArg(subject)],
        extendTo
      );
    }
    return this.extendFootprintTtl(
      signer,
      "get",
      [this.addressArg(subject), this.stringArg(credentialType)],
      extendTo
    );
  }

  /**
   * Classify a credential's current status in one call. Distinguishes absent,
   * issuer-suspended, expired and valid using on-chain state.
   */
  async credentialStatus(
    subject: string,
    credentialType: string
  ): Promise<CredentialStatusResult> {
    if (!(await this.has(subject, credentialType))) {
      return { status: "absent", credential: null, issuerSuspended: false };
    }
    const credential = toCredential(
      await this.simulate<unknown>("get", [
        this.addressArg(subject),
        this.stringArg(credentialType),
      ])
    );
    const issuerSuspended = await this.isSuspended(credential.issuer);
    if (issuerSuspended) {
      return { status: "issuer_suspended", credential, issuerSuspended: true };
    }
    const valid = await this.verify(subject, credentialType);
    return {
      status: valid ? "valid" : "expired",
      credential,
      issuerSuspended: false,
    };
  }

  /** Returns true if the credential exists and has not expired. */
  async verify(subject: string, credentialType: string): Promise<boolean> {
    return this.simulate<boolean>("verify", [
      this.addressArg(subject),
      this.stringArg(credentialType),
    ]);
  }

  /** Returns true if a credential exists, even if it has expired. */
  async has(subject: string, credentialType: string): Promise<boolean> {
    return this.simulate<boolean>("has", [
      this.addressArg(subject),
      this.stringArg(credentialType),
    ]);
  }

  /** Fetch full credential data, or null if it does not exist. */
  async get(
    subject: string,
    credentialType: string
  ): Promise<Credential | null> {
    if (!(await this.has(subject, credentialType))) return null;
    return toCredential(
      await this.simulate<unknown>("get", [
        this.addressArg(subject),
        this.stringArg(credentialType),
      ])
    );
  }

  /** Number of credentials currently held by a subject. */
  async credentialCount(subject: string): Promise<number> {
    return this.simulate<number>("credential_count", [
      this.addressArg(subject),
    ]);
  }

  /** Issue a credential. Requires the issuer signer. */
  async issue(
    signer: SignerLike,
    issuer: string,
    subject: string,
    credentialType: string,
    contentHash: Uint8Array,
    expiresAt: bigint | number
  ): Promise<TransactionResult> {
    if (contentHash.length !== 32) {
      throw new Error("contentHash must be exactly 32 bytes");
    }
    return this.submit(
      "issue",
      [
        this.addressArg(issuer),
        this.addressArg(subject),
        this.stringArg(credentialType),
        this.bytesArg(contentHash),
        this.u64Arg(expiresAt),
      ],
      signer
    );
  }

  /** Revoke a credential. Requires the issuer or admin signer. */
  async revoke(
    signer: SignerLike,
    caller: string,
    subject: string,
    credentialType: string
  ): Promise<TransactionResult> {
    return this.submit(
      "revoke",
      [
        this.addressArg(caller),
        this.addressArg(subject),
        this.stringArg(credentialType),
      ],
      signer
    );
  }
}
