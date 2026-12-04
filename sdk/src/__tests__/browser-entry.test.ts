import * as browser from "../browser";
import * as root from "../index";
import { coerceSigner } from "../signer-adapter";
import type { Signer } from "../types";

describe("browser entry point", () => {
  it("exports the contract clients", () => {
    expect(typeof browser.SoulboundTokenClient).toBe("function");
    expect(typeof browser.CredentialRegistryClient).toBe("function");
    expect(typeof browser.ReputationScoreClient).toBe("function");
    expect(typeof browser.IdentityAggregatorClient).toBe("function");
    expect(typeof browser.toIdentityProfile).toBe("function");
  });

  it("does not export keypair signing", () => {
    expect(browser).not.toHaveProperty("KeypairSigner");
    expect(browser).not.toHaveProperty("asSigner");
    expect(root).toHaveProperty("KeypairSigner");
  });
});

describe("coerceSigner", () => {
  const wallet: Signer = {
    publicKey: () => "G...",
    signTransaction: async (xdr) => xdr,
  };

  it("returns an existing signer unchanged", () => {
    expect(coerceSigner(wallet)).toBe(wallet);
  });

  it("rejects values that are neither a signer nor a keypair", () => {
    expect(() => coerceSigner({} as Signer)).toThrow(/invalid signer/);
  });
});
