import {
  Operation,
  Transaction,
  TransactionBuilder,
  authorizeEntry,
  inspectAuthEntry,
  xdr,
} from "@stellar/stellar-sdk";
import { coerceSigner } from "./signer-adapter";
import type { SignerLike } from "./signer";

function sorobanDataOf(tx: Transaction): xdr.SorobanTransactionData {
  const envelope = tx.toEnvelope();
  if (envelope.type !== "envelopeTypeTx") {
    throw new Error("multi-party signing requires a transaction envelope");
  }
  const ext = envelope.value.tx.ext;
  if (ext.type !== "sorobanData") {
    throw new Error("prepared Soroban transaction has no resource data");
  }
  return ext.value;
}

/**
 * Signs any unsigned Soroban address-credential auth entries owned by the
 * supplied signers. Source-account authorization is left to the transaction
 * envelope signer.
 */
export async function signAuthorizationEntries(
  prepared: Transaction,
  authSigners: SignerLike[],
  opts: { networkPassphrase: string; validUntilLedgerSeq: number }
): Promise<Transaction> {
  if (authSigners.length === 0) return prepared;

  const operation = prepared.operations[0];
  if (!operation || operation.type !== "invokeHostFunction") {
    throw new Error(
      "multi-party signing requires an invokeHostFunction transaction"
    );
  }

  const auth = [...(operation.auth ?? [])];
  for (const signerLike of authSigners) {
    const signer = coerceSigner(signerLike);
    const address = signer.publicKey();
    if (!signer.signAuthEntry) {
      throw new Error(
        `signer ${address} does not support Soroban auth entry signing`
      );
    }
    const signAuthEntry = signer.signAuthEntry.bind(signer);
    let signedEntries = 0;
    for (let index = 0; index < auth.length; index += 1) {
      const entry = auth[index];
      const info = inspectAuthEntry(entry);
      if (info.address !== address) continue;
      auth[index] = await authorizeEntry(
        entry,
        async (preimage) => ({
          signature: await signAuthEntry(preimage.toXdr("base64"), {
            networkPassphrase: opts.networkPassphrase,
            address,
          }),
          publicKey: address,
        }),
        opts.validUntilLedgerSeq,
        opts.networkPassphrase,
        address
      );
      signedEntries += 1;
    }
    if (signedEntries === 0) {
      throw new Error(
        `no Soroban authorization entry requires a signature from ${address}`
      );
    }
  }

  const sorobanData = sorobanDataOf(prepared);
  return TransactionBuilder.cloneFrom(prepared, { sorobanData })
    .clearOperations()
    .addOperation(
      Operation.invokeHostFunction({
        source: operation.source,
        func: operation.func,
        auth,
      })
    )
    .build();
}
