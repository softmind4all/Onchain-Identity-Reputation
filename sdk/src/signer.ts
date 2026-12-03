import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Signer } from "./types";

export type SignerLike = Signer | Keypair;

/**
 * Signs prepared Soroban transactions with a local Stellar keypair.
 * Intended for backend/oracle services and integration scripts, not browsers.
 */
export class KeypairSigner implements Signer {
  constructor(private readonly keypair: Keypair) {}

  publicKey(): string {
    return this.keypair.publicKey();
  }

  async signTransaction(
    xdr: string,
    opts: { networkPassphrase: string; address?: string }
  ): Promise<string> {
    const tx = TransactionBuilder.fromXDR(
      xdr,
      opts.networkPassphrase
    ) as unknown as {
      sign(keypair: Keypair): void;
      toXDR(): string;
    };
    tx.sign(this.keypair);
    return tx.toXDR();
  }
}

export function asSigner(value: SignerLike): Signer {
  const candidate = value as Signer;
  if (typeof candidate.signTransaction === "function") {
    return candidate;
  }
  return new KeypairSigner(value as Keypair);
}
