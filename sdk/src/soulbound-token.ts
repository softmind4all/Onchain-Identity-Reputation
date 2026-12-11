import { SorobanContractClient } from "./client";
import { toTokenData } from "./convert";
import type { SignerLike } from "./signer";
import type {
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
}
