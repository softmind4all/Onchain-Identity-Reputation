import type { StellarIdentityConfig } from "@stellar-identity/sdk/browser";
import { resolveNetworkConfig, type NetworkConfig } from "./network";

/**
 * Read the public environment explicitly. Next.js inlines `NEXT_PUBLIC_*`
 * member expressions at build time, so do not pass `process.env` wholesale.
 */
function readNetworkEnv() {
  return {
    NEXT_PUBLIC_STELLAR_NETWORK: process.env.NEXT_PUBLIC_STELLAR_NETWORK,
    NEXT_PUBLIC_NETWORK_PASSPHRASE:
      process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE,
    NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
    NEXT_PUBLIC_ALLOW_MAINNET: process.env.NEXT_PUBLIC_ALLOW_MAINNET,
  };
}

/**
 * Returns the validated network for this build.
 * Throws on a mismatched or under-specified configuration.
 */
export function getNetworkConfig(): NetworkConfig {
  return resolveNetworkConfig(readNetworkEnv());
}

/**
 * Returns the SDK config for the current environment.
 * Set contract addresses in .env.local after deployment.
 *
 * `sourceAccount` is required for read-only simulations and should be the
 * connected wallet address.
 */
export function getSdkConfig(sourceAccount?: string): StellarIdentityConfig {
  const network = getNetworkConfig();
  return {
    rpcUrl: network.rpcUrl,
    networkPassphrase: network.passphrase,
    sourceAccount,
    contracts: {
      soulboundToken:
        process.env.NEXT_PUBLIC_SOULBOUND_CONTRACT ?? "",
      credentialRegistry:
        process.env.NEXT_PUBLIC_CREDENTIAL_CONTRACT ?? "",
      reputationScore:
        process.env.NEXT_PUBLIC_REPUTATION_CONTRACT ?? "",
      identityAggregator:
        process.env.NEXT_PUBLIC_AGGREGATOR_CONTRACT ?? "",
    },
  };
}
