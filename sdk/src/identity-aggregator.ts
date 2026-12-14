import {
  DEFAULT_TTL_EXTEND_TO,
  SorobanContractClient,
} from "./client";
import { toIdentityProfile } from "./convert";
import type { SignerLike } from "./signer";
import type {
  IdentityProfile,
  StellarIdentityConfig,
  TransactionResult,
} from "./types";

/**
 * High-level client for the identity-aggregator contract.
 * This is the primary entry point for most dApp integrations.
 *
 * ## Usage
 * ```ts
 * const client = new IdentityAggregatorClient(config);
 * const profile = await client.profile("G...");
 * console.log(profile.reputationScore);
 * ```
 */
export class IdentityAggregatorClient extends SorobanContractClient {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.identityAggregator);
  }

  async initialize(
    signer: SignerLike,
    admin: string,
    soulboundContract: string,
    credentialContract: string,
    reputationContract: string
  ): Promise<TransactionResult> {
    return this.submit(
      "initialize",
      [
        this.addressArg(admin),
        this.addressArg(soulboundContract),
        this.addressArg(credentialContract),
        this.addressArg(reputationContract),
      ],
      signer
    );
  }

  /** Returns the full aggregated identity profile for `subject`. */
  async profile(subject: string): Promise<IdentityProfile> {
    return toIdentityProfile(
      await this.simulate<unknown>("profile", [this.addressArg(subject)])
    );
  }

  /**
   * Extend the TTL of entries read by `has_token(subject)` with a real
   * `extendFootprintTtl` transaction. Requires a funded signer.
   */
  async extendTtl(
    signer: SignerLike,
    subject: string,
    extendTo = DEFAULT_TTL_EXTEND_TO
  ): Promise<TransactionResult> {
    return this.extendFootprintTtl(
      signer,
      "has_token",
      [this.addressArg(subject)],
      extendTo
    );
  }

  /** Quick check: does this address hold a soulbound token? */
  async hasToken(subject: string): Promise<boolean> {
    return this.simulate<boolean>("has_token", [this.addressArg(subject)]);
  }
}
