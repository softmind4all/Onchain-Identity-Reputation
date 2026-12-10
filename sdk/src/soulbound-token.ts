import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { SorobanClientBase, type TransactionSigner } from "./client-base";
import type { TokenData, StellarIdentityConfig } from "./types";

/**
 * Client for the soulbound-token Soroban contract.
 */
export class SoulboundTokenClient extends SorobanClientBase {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.soulboundToken);
  }

  /**
   * Returns token metadata for `owner`, or null if no token exists.
   */
  async get(owner: string): Promise<TokenData | null> {
    try {
      const raw = await this.simulateRead<{ uri: string; issued_at: bigint | number }>(
        "get",
        [new Address(owner).toScVal()],
        owner
      );
      return {
        uri: raw.uri,
        issuedAt: BigInt(raw.issued_at),
      };
    } catch (err) {
      if (err instanceof Error && /NotFound|Error\(Contract, #3\)/i.test(err.message)) {
        return null;
      }
      throw err;
    }
  }

  /**
   * Returns true if `owner` holds a soulbound token.
   */
  async hasToken(owner: string): Promise<boolean> {
    return this.simulateRead<boolean>(
      "has_token",
      [new Address(owner).toScVal()],
      owner
    );
  }

  /**
   * Returns true if the token is locked (always true for soulbound tokens).
   */
  async locked(): Promise<boolean> {
    return this.simulateRead<boolean>("locked", []);
  }

  /**
   * Mint a soulbound token. Requires admin signer.
   */
  async mint(signer: TransactionSigner, recipient: string, uri: string): Promise<string> {
    return this.submitWrite(signer, "mint", [
      new Address(recipient).toScVal(),
      nativeToScVal(uri, { type: "string" }),
    ]);
  }

  /**
   * Revoke a soulbound token. Requires admin signer.
   */
  async revoke(signer: TransactionSigner, owner: string): Promise<string> {
    return this.submitWrite(signer, "revoke", [new Address(owner).toScVal()]);
  }

  /**
   * Return the current admin address.
   */
  async admin(): Promise<string> {
    return this.simulateRead<string>("admin", []);
  }

  /**
   * Extend persistent TTL for a soulbound token entry.
   */
  async extendTokenTtl(signer: TransactionSigner, owner: string): Promise<string> {
    return this.submitWrite(signer, "extend_token_ttl", [
      new Address(owner).toScVal(),
    ]);
  }
}
