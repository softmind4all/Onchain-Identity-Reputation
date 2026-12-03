import { Address } from "@stellar/stellar-sdk";
import { SorobanClientBase } from "./client-base";
import type { IdentityProfile, StellarIdentityConfig } from "./types";

/**
 * High-level client for the identity-aggregator contract.
 * This is the primary entry point for most dApp integrations.
 */
export class IdentityAggregatorClient extends SorobanClientBase {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.identityAggregator);
  }

  /**
   * Returns the full aggregated identity profile for `subject`.
   */
  async profile(subject: string): Promise<IdentityProfile> {
    const raw = await this.simulateRead<{
      subject: string;
      has_soulbound: boolean;
      reputation_score: number;
      credential_count: number;
    }>("profile", [new Address(subject).toScVal()], subject);

    return {
      subject: raw.subject,
      hasSoulbound: Boolean(raw.has_soulbound),
      reputationScore: Number(raw.reputation_score),
      credentialCount: Number(raw.credential_count),
    };
  }

  /**
   * Quick check: does this address hold a soulbound token?
   */
  async hasToken(subject: string): Promise<boolean> {
    return this.simulateRead<boolean>(
      "has_token",
      [new Address(subject).toScVal()],
      subject
    );
  }
}
