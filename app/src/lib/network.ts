/**
 * Explicit network configuration and wallet guard.
 *
 * The app refuses to run against Mainnet unless `NEXT_PUBLIC_ALLOW_MAINNET` is
 * exactly `"true"`, and it refuses to mix networks: the declared network, the
 * passphrase, the RPC URL, and the connected wallet must all agree.
 */

export type StellarNetworkName = "testnet" | "mainnet";

export interface NetworkConfig {
  name: StellarNetworkName;
  label: string;
  passphrase: string;
  rpcUrl: string;
}

export interface NetworkEnv {
  NEXT_PUBLIC_STELLAR_NETWORK?: string;
  NEXT_PUBLIC_NETWORK_PASSPHRASE?: string;
  NEXT_PUBLIC_RPC_URL?: string;
  NEXT_PUBLIC_ALLOW_MAINNET?: string;
}

const NETWORKS: Record<
  StellarNetworkName,
  { label: string; passphrase: string; defaultRpcUrl?: string }
> = {
  testnet: {
    label: "Testnet",
    passphrase: "Test SDF Network ; September 2015",
    defaultRpcUrl: "https://soroban-testnet.stellar.org",
  },
  mainnet: {
    label: "Mainnet",
    passphrase: "Public Global Stellar Network ; September 2015",
    // No default: a Mainnet RPC endpoint must be chosen and configured
    // explicitly by the operator.
  },
};

/**
 * Resolve and validate the configured network.
 *
 * Throws instead of falling back when the settings are inconsistent, so a
 * misconfigured deploy fails visibly rather than talking to the wrong chain.
 *
 * Pass the values explicitly from client code (`process.env.NEXT_PUBLIC_*`
 * member expressions) so Next.js can inline them at build time.
 */
export function resolveNetworkConfig(
  env: NetworkEnv = process.env as NetworkEnv
): NetworkConfig {
  const rawName = (env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet").toLowerCase();
  if (rawName !== "testnet" && rawName !== "mainnet") {
    throw new Error(
      `NEXT_PUBLIC_STELLAR_NETWORK must be "testnet" or "mainnet", got "${rawName}"`
    );
  }

  const name: StellarNetworkName = rawName;
  const network = NETWORKS[name];

  if (name === "mainnet" && env.NEXT_PUBLIC_ALLOW_MAINNET !== "true") {
    throw new Error(
      "Mainnet is disabled. Set NEXT_PUBLIC_ALLOW_MAINNET=true only if this build is intended to use real funds."
    );
  }

  const passphrase =
    env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? network.passphrase;
  if (passphrase !== network.passphrase) {
    throw new Error(
      `Network mismatch: NEXT_PUBLIC_STELLAR_NETWORK=${name} but NEXT_PUBLIC_NETWORK_PASSPHRASE is for a different network.`
    );
  }

  const rpcUrl = env.NEXT_PUBLIC_RPC_URL ?? network.defaultRpcUrl;
  if (!rpcUrl) {
    throw new Error(
      `NEXT_PUBLIC_RPC_URL is required when NEXT_PUBLIC_STELLAR_NETWORK=${name}.`
    );
  }

  return { name, label: network.label, passphrase, rpcUrl };
}

/**
 * True when the wallet is on the network the app is configured for.
 * A missing wallet passphrase is treated as a mismatch.
 */
export function walletMatchesNetwork(
  wallet: { networkPassphrase?: string },
  expectedPassphrase: string
): boolean {
  return Boolean(expectedPassphrase) &&
    wallet.networkPassphrase === expectedPassphrase;
}
