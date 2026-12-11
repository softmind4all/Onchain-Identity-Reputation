import {
  Account,
  Keypair,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { KeypairSigner, asSigner } from "../signer";

const PASS = "Test SDF Network ; September 2015";

describe("KeypairSigner", () => {
  it("exposes the public key", () => {
    const keypair = Keypair.random();
    expect(new KeypairSigner(keypair).publicKey()).toBe(
      keypair.publicKey()
    );
  });

  it("signs a transaction and returns a parseable envelope", async () => {
    const keypair = Keypair.random();
    const signer = new KeypairSigner(keypair);
    const tx = new TransactionBuilder(
      new Account(keypair.publicKey(), "0"),
      { fee: "100", networkPassphrase: PASS }
    )
      .addOperation(Operation.bumpSequence({ bumpTo: "1" }))
      .setTimeout(30)
      .build();

    const signedXdr = await signer.signTransaction(tx.toXDR(), {
      networkPassphrase: PASS,
      address: keypair.publicKey(),
    });
    const parsed = TransactionBuilder.fromXDR(signedXdr, PASS) as unknown as {
      signatures: unknown[];
      source: string;
    };

    expect(parsed.signatures).toHaveLength(1);
    expect(parsed.source).toBe(keypair.publicKey());
  });

  it("normalizes a Keypair and keeps an existing Signer", () => {
    const keypair = Keypair.random();
    const signer = new KeypairSigner(keypair);
    expect(asSigner(keypair)).toBeInstanceOf(KeypairSigner);
    expect(asSigner(signer)).toBe(signer);
  });
});
