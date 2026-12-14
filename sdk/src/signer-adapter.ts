import { TransactionBuilder, hash, xdr } from "@stellar/stellar-sdk";
import type { Signer } from "./types";
import type { SignerLike } from "./signer";

/**
 * Resolves anything `SignerLike` to a `Signer` without importing the
 * `KeypairSigner` (and therefore the local keypair code) at runtime.
 *
 * Kept separate from `signer.ts` so the browser entry point never pulls
 * `KeypairSigner` into a browser bundle; a raw `Keypair` is still accepted for
 * Node callers, and is wrapped structurally.
 */
export function coerceSigner(value: SignerLike): Signer {
  const candidate = value as Signer;
  if (typeof candidate.signTransaction === "function") {
    return candidate;
  }

  const keypair = value as unknown as {
    publicKey: () => string;
    sign: (payload: Uint8Array) => Uint8Array;
  };
  if (typeof keypair.publicKey !== "function") {
    throw new Error(
      "invalid signer: pass a Signer or a Stellar Keypair"
    );
  }

  return {
    publicKey: () => keypair.publicKey(),
    async signTransaction(xdr, opts) {
      const tx = TransactionBuilder.fromXDR(
        xdr,
        opts.networkPassphrase
      ) as unknown as {
        sign(keypair: unknown): void;
        toXDR(): string;
      };
      tx.sign(keypair);
      return tx.toXDR();
    },
    async signAuthEntry(preimageXdr) {
      const preimage = xdr.HashIdPreimage.fromXdr(preimageXdr, "base64");
      return new Uint8Array(keypair.sign(hash(preimage.toXdr())));
    },
  };
}
