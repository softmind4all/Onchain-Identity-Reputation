import { jest } from "@jest/globals";
import {
  FreighterSigner,
  type FreighterSign,
} from "../src/lib/freighter";

const ADDRESS =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const PASS = "Test SDF Network ; September 2015";

describe("FreighterSigner", () => {
  it("returns the signed XDR from Freighter", async () => {
    const sign = jest.fn().mockResolvedValue({
      signedTxXdr: "signed-xdr",
      signerAddress: ADDRESS,
    }) as unknown as FreighterSign;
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
    const sign = jest.fn().mockResolvedValue({
      signedTxXdr: "",
      signerAddress: ADDRESS,
      error: { message: "user rejected" },
    }) as unknown as FreighterSign;
    const signer = new FreighterSigner(ADDRESS, sign);

    await expect(
      signer.signTransaction("unsigned-xdr", {
        networkPassphrase: PASS,
      })
    ).rejects.toThrow("user rejected");
  });
});
