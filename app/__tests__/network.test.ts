import {
  resolveNetworkConfig,
  walletMatchesNetwork,
} from "../src/lib/network";

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const MAINNET_PASSPHRASE = "Public Global Stellar Network ; September 2015";

describe("resolveNetworkConfig", () => {
  it("defaults to Testnet", () => {
    expect(resolveNetworkConfig({})).toEqual({
      name: "testnet",
      label: "Testnet",
      passphrase: TESTNET_PASSPHRASE,
      rpcUrl: "https://soroban-testnet.stellar.org",
    });
  });

  it("rejects an unknown network name", () => {
    expect(() =>
      resolveNetworkConfig({ NEXT_PUBLIC_STELLAR_NETWORK: "futurenet" })
    ).toThrow('must be "testnet" or "mainnet"');
  });

  it("refuses Mainnet without the explicit opt-in", () => {
    expect(() =>
      resolveNetworkConfig({
        NEXT_PUBLIC_STELLAR_NETWORK: "mainnet",
        NEXT_PUBLIC_RPC_URL: "https://rpc.example",
      })
    ).toThrow("Mainnet is disabled");
  });

  it("allows Mainnet only with the opt-in, RPC and matching passphrase", () => {
    expect(
      resolveNetworkConfig({
        NEXT_PUBLIC_STELLAR_NETWORK: "mainnet",
        NEXT_PUBLIC_ALLOW_MAINNET: "true",
        NEXT_PUBLIC_RPC_URL: "https://rpc.example",
      })
    ).toEqual({
      name: "mainnet",
      label: "Mainnet",
      passphrase: MAINNET_PASSPHRASE,
      rpcUrl: "https://rpc.example",
    });
  });

  it("requires an RPC URL for Mainnet", () => {
    expect(() =>
      resolveNetworkConfig({
        NEXT_PUBLIC_STELLAR_NETWORK: "mainnet",
        NEXT_PUBLIC_ALLOW_MAINNET: "true",
      })
    ).toThrow("NEXT_PUBLIC_RPC_URL is required");
  });

  it("rejects a passphrase from another network", () => {
    expect(() =>
      resolveNetworkConfig({
        NEXT_PUBLIC_STELLAR_NETWORK: "testnet",
        NEXT_PUBLIC_NETWORK_PASSPHRASE: MAINNET_PASSPHRASE,
      })
    ).toThrow("Network mismatch");
  });
});

describe("walletMatchesNetwork", () => {
  it("accepts a wallet on the configured network", () => {
    expect(
      walletMatchesNetwork(
        { networkPassphrase: TESTNET_PASSPHRASE },
        TESTNET_PASSPHRASE
      )
    ).toBe(true);
  });

  it("rejects a wallet on another network", () => {
    expect(
      walletMatchesNetwork(
        { networkPassphrase: MAINNET_PASSPHRASE },
        TESTNET_PASSPHRASE
      )
    ).toBe(false);
  });

  it("treats a missing wallet passphrase as a mismatch", () => {
    expect(walletMatchesNetwork({}, TESTNET_PASSPHRASE)).toBe(false);
  });
});
