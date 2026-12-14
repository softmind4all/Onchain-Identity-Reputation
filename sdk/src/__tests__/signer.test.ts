import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  hash,
  xdr,
} from "@stellar/stellar-sdk";
import {
  KeypairMessageSigner,
  KeypairSigner,
  asSigner,
} from "../signer";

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

  it("signs SEP-53 messages with KeypairMessageSigner", async () => {
    const keypair = Keypair.random();
    const signer = new KeypairMessageSigner(keypair);
    expect(signer.publicKey()).toBe(keypair.publicKey());
    const message = "hello selective disclosure";
    const signature = await signer.signMessage(message);
    expect(signature).toHaveLength(64);
    expect(keypair.verifyMessage(message, signature)).toBe(true);
  });

  it("signs Soroban authorization preimages with KeypairSigner", async () => {
    const keypair = Keypair.random();
    const signer = new KeypairSigner(keypair);
    const scAddress = keypair.publicKey();
    const invocation = new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(scAddress).toScAddress(),
            functionName: "x",
            args: [],
          })
        ),
      subInvocations: [],
    });
    const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(PASS)),
        nonce: 1n,
        invocation,
        signatureExpirationLedger: 100,
      })
    );
    const preimageXdr = preimage.toXdr("base64");
    const signature = await signer.signAuthEntry(preimageXdr, {
      networkPassphrase: PASS,
      address: keypair.publicKey(),
    });
    expect(signature).toHaveLength(64);
    const digest = hash(
      xdr.HashIdPreimage.fromXdr(preimageXdr, "base64").toXdr()
    );
    expect(keypair.verify(digest, signature)).toBe(true);
  });

  it("normalizes a Keypair and keeps an existing Signer", () => {
    const keypair = Keypair.random();
    const signer = new KeypairSigner(keypair);
    expect(asSigner(keypair)).toBeInstanceOf(KeypairSigner);
    expect(asSigner(signer)).toBe(signer);
  });
});
