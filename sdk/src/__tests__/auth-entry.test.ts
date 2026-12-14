import {
  Account,
  Address,
  Contract,
  Keypair,
  Operation,
  Transaction,
  TransactionBuilder,
  inspectAuthEntry,
  xdr,
} from "@stellar/stellar-sdk";
import { signAuthorizationEntries } from "../auth-entry";
import { KeypairSigner } from "../signer";

const PASS = "Test SDF Network ; September 2015";
const SOURCE = "GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP";
const CONTRACT =
  "CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S";

function unsignedAuthEntry(address: string): xdr.SorobanAuthorizationEntry {
  const scAddress = Address.fromString(address).toScAddress();
  const credentials = xdr.SorobanCredentials.sorobanCredentialsAddressV2(
    new xdr.SorobanAddressCredentials({
      address: scAddress,
      nonce: 7n,
      signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVec([]),
    })
  );
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function:
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: scAddress,
          functionName: "begin_recovery",
          args: [],
        })
      ),
    subInvocations: [],
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials,
    rootInvocation: invocation,
  });
}

function preparedTransaction(auth: xdr.SorobanAuthorizationEntry[]): Transaction {
  const contract = new Contract(CONTRACT);
  const raw = contract.call("begin_recovery") as unknown as {
    body: { value: { hostFunction: xdr.HostFunction } };
  };
  const data = new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 100,
      diskReadBytes: 100,
      writeBytes: 100,
    }),
    resourceFee: 500n,
  });
  return new TransactionBuilder(new Account(SOURCE, "10"), {
    fee: "100",
    networkPassphrase: PASS,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: raw.body.value.hostFunction,
        auth,
      })
    )
    .setTimeout(300)
    .setSorobanData(data)
    .build();
}

describe("signAuthorizationEntries", () => {
  it("signs the matching address credential and preserves transaction fields", async () => {
    const newOwner = Keypair.random();
    const prepared = preparedTransaction([
      unsignedAuthEntry(newOwner.publicKey()),
    ]);

    const signed = await signAuthorizationEntries(
      prepared,
      [new KeypairSigner(newOwner)],
      { networkPassphrase: PASS, validUntilLedgerSeq: 500 }
    );

    const operation = signed.operations[0] as unknown as {
      auth?: xdr.SorobanAuthorizationEntry[];
    };
    const entry = operation.auth?.[0];
    expect(entry).toBeDefined();
    const info = inspectAuthEntry(entry!);
    expect(info.address).toBe(newOwner.publicKey());
    expect(info.signed).toBe(true);
    expect(info.signatureExpirationLedger).toBe(500);
    expect(signed.source).toBe(prepared.source);
    expect(signed.sequence).toBe(prepared.sequence);
    expect(signed.fee).toBe(prepared.fee);
    expect(signed.timeBounds).toEqual(prepared.timeBounds);
    const before = prepared.toEnvelope();
    const after = signed.toEnvelope();
    expect(after.type === "envelopeTypeTx" && after.value.tx.ext.type).toBe(
      "sorobanData"
    );
    expect(before.type === "envelopeTypeTx" && before.value.tx.ext.type).toBe(
      "sorobanData"
    );
  });

  it("rejects a signer that has no matching auth entry", async () => {
    const newOwner = Keypair.random();
    const stranger = Keypair.random();
    const prepared = preparedTransaction([
      unsignedAuthEntry(newOwner.publicKey()),
    ]);

    await expect(
      signAuthorizationEntries(prepared, [new KeypairSigner(stranger)], {
        networkPassphrase: PASS,
        validUntilLedgerSeq: 500,
      })
    ).rejects.toThrow(/no Soroban authorization entry requires a signature/);
  });

  it("rejects a signer without auth-entry support", async () => {
    const newOwner = Keypair.random();
    const prepared = preparedTransaction([
      unsignedAuthEntry(newOwner.publicKey()),
    ]);

    await expect(
      signAuthorizationEntries(
        prepared,
        [
          {
            publicKey: () => newOwner.publicKey(),
            signTransaction: async (txXdr) => txXdr,
          },
        ],
        { networkPassphrase: PASS, validUntilLedgerSeq: 500 }
      )
    ).rejects.toThrow(/does not support Soroban auth entry signing/);
  });
});
