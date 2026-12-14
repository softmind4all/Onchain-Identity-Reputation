import { jest } from "@jest/globals";
import {
  FreighterSigner,
  type FreighterSign,
  type FreighterSignAuthEntry,
} from "../src/lib/freighter";

const ADDRESS =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const PASS = "Test SDF Network ; September 2015";

describe("FreighterSigner", () => {
  it("returns the signed XDR from Freighter", async () => {
    const sign = jest.fn<FreighterSign>().mockResolvedValue({
      signedTxXdr: "signed-xdr",
      signerAddress: ADDRESS,
    });
    const signer = new FreighterSigner(ADDRESS, sign);

    const signed = await signer.signTransaction("unsigned-xdr", {
      networkPassphrase: PASS,
    });

    expect(signed).toBe("signed-xdr");
    expect(signer.publicKey()).toBe(ADDRESS);
    expect(sign).toHaveBeenCalledWith("unsigned-xdr", {
      networkPassphrase: PASS,
      address: ADDRESS,
    });
  });

  it("throws when Freighter refuses to sign", async () => {
    const sign = jest.fn<FreighterSign>().mockResolvedValue({
      signedTxXdr: "",
      signerAddress: ADDRESS,
      error: { message: "user rejected" },
    });
    const signer = new FreighterSigner(ADDRESS, sign);

    await expect(
      signer.signTransaction("unsigned-xdr", {
        networkPassphrase: PASS,
      })
    ).rejects.toThrow("user rejected");
  });

  it("signs Soroban authorization entries and decodes the signature", async () => {
    const signature = new Uint8Array([1, 2, 3, 4]);
    const signAuth = jest.fn<FreighterSignAuthEntry>().mockResolvedValue({
      signedAuthEntry: Buffer.from(signature).toString("base64"),
      signerAddress: ADDRESS,
    });
    const signer = new FreighterSigner(
      ADDRESS,
      jest.fn<FreighterSign>(),
      signAuth
    );

    const result = await signer.signAuthEntry("preimage-xdr", {
      networkPassphrase: PASS,
      address: ADDRESS,
    });

    expect(Array.from(result)).toEqual([1, 2, 3, 4]);
    expect(signAuth).toHaveBeenCalledWith("preimage-xdr", {
      networkPassphrase: PASS,
      address: ADDRESS,
    });
  });

  it("rejects an auth entry signed by another account", async () => {
    const signAuth = jest.fn<FreighterSignAuthEntry>().mockResolvedValue({
      signedAuthEntry: Buffer.from([1]).toString("base64"),
      signerAddress:
        "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    });
    const signer = new FreighterSigner(
      ADDRESS,
      jest.fn<FreighterSign>(),
      signAuth
    );

    await expect(
      signer.signAuthEntry("preimage-xdr", {
        networkPassphrase: PASS,
        address: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      })
    ).rejects.toThrow("different account");
  });
});
