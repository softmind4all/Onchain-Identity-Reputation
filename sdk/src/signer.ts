import {
  Keypair,
  TransactionBuilder,
  hash,
  xdr,
} from "@stellar/stellar-sdk";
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

  async signAuthEntry(
    preimageXdr: string,
    _opts: { networkPassphrase: string; address?: string }
  ): Promise<Uint8Array> {
    const preimage = xdr.HashIdPreimage.fromXdr(preimageXdr, "base64");
    return new Uint8Array(this.keypair.sign(hash(preimage.toXdr())));
  }
}

/** Signs arbitrary messages per SEP-53 (used for selective disclosure). */
export interface MessageSigner {
  publicKey(): string;
  signMessage(message: string): Promise<Uint8Array>;
}

export class KeypairMessageSigner implements MessageSigner {
  constructor(private readonly keypair: Keypair) {}

  publicKey(): string {
    return this.keypair.publicKey();
  }

  async signMessage(message: string): Promise<Uint8Array> {
    return new Uint8Array(this.keypair.signMessage(message));
  }
}

export function asSigner(value: SignerLike): Signer {
  const candidate = value as Signer;
  if (typeof candidate.signTransaction === "function") {
    return candidate;
  }
  return new KeypairSigner(value as Keypair);
}
