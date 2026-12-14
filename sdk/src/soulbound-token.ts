import { SorobanContractClient } from "./client";
import { toRecoveryRequest, toTokenData } from "./convert";
import type { SignerLike } from "./signer";
import type {
  RecoveryRequest,
  StellarIdentityConfig,
  TokenData,
  TransactionResult,
} from "./types";

/**
 * Client for the soulbound-token Soroban contract.
 *
 * ## Usage
 * ```ts
 * const client = new SoulboundTokenClient(config);
 * const token = await client.get("G...");
 * ```
 */
export class SoulboundTokenClient extends SorobanContractClient {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.soulboundToken);
  }

  /** Initialize the contract with an admin. Deploy and initialize atomically. */
  async initialize(
    signer: SignerLike,
    admin: string
  ): Promise<TransactionResult> {
    return this.submit("initialize", [this.addressArg(admin)], signer);
  }

  /** Returns token metadata for `owner`, or null if no token exists. */
  async get(owner: string): Promise<TokenData | null> {
    if (!(await this.has(owner))) return null;
    return toTokenData(
      await this.simulate<unknown>("get", [this.addressArg(owner)])
    );
  }

  /** Non-panicking existence check. */
  async has(owner: string): Promise<boolean> {
    return this.simulate<boolean>("has", [this.addressArg(owner)]);
  }

  /**
   * Extend the stored TTL of an owner's token with a real transaction.
   * `has()` only simulates, so a keeper must submit a transaction to commit
   * the TTL extension. Requires a funded signer.
   */
  async extendTtl(
    signer: SignerLike,
    owner: string
  ): Promise<TransactionResult> {
    return this.submit("has", [this.addressArg(owner)], signer);
  }

  /** Returns true — soulbound tokens are always locked. */
  async locked(): Promise<boolean> {
    return this.simulate<boolean>("locked");
  }

  /** Mint a soulbound token. Requires the admin signer. */
  async mint(
    signer: SignerLike,
    recipient: string,
    uri: string
  ): Promise<TransactionResult> {
    return this.submit(
      "mint",
      [this.addressArg(recipient), this.stringArg(uri)],
      signer
    );
  }

  /** Revoke a token. Requires the admin signer. */
  async revoke(
    signer: SignerLike,
    owner: string
  ): Promise<TransactionResult> {
    return this.submit("revoke", [this.addressArg(owner)], signer);
  }

  /** Set the delay between `beginRecovery` and `completeRecovery`. Admin only. */
  async setRecoveryDelay(
    signer: SignerLike,
    seconds: bigint | number
  ): Promise<TransactionResult> {
    return this.submit(
      "set_recovery_delay",
      [this.u64Arg(seconds)],
      signer
    );
  }

  /** Current recovery delay in seconds. */
  async recoveryDelay(): Promise<bigint> {
    return this.simulate<bigint>("recovery_delay");
  }

  /** Pending recovery request for an address, or null. */
  async recovery(owner: string): Promise<RecoveryRequest | null> {
    const raw = await this.simulate<unknown>("recovery", [
      this.addressArg(owner),
    ]);
    if (raw == null) return null;
    return toRecoveryRequest(raw);
  }

  /** Start a recovery. Requires the admin signer and the new owner's signature. */
  async beginRecovery(
    signer: SignerLike,
    oldOwner: string,
    newOwner: string
  ): Promise<TransactionResult> {
    return this.submit(
      "begin_recovery",
      [this.addressArg(oldOwner), this.addressArg(newOwner)],
      signer
    );
  }

  /** Cancel a pending recovery. The old owner or the admin may cancel. */
  async cancelRecovery(
    signer: SignerLike,
    caller: string,
    oldOwner: string
  ): Promise<TransactionResult> {
    return this.submit(
      "cancel_recovery",
      [this.addressArg(caller), this.addressArg(oldOwner)],
      signer
    );
  }

  /** Complete a recovery after the delay. Admin only. */
  async completeRecovery(
    signer: SignerLike,
    oldOwner: string
  ): Promise<TransactionResult> {
    return this.submit(
      "complete_recovery",
      [this.addressArg(oldOwner)],
      signer
    );
  }
}
