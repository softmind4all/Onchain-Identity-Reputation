import type { StellarIdentityConfig } from "@stellar-identity/sdk/browser";

/**
 * Returns the SDK config for the current environment.
 * Set contract addresses in .env.local after deployment.
 *
 * `sourceAccount` is required for read-only simulations and should be the
 * connected wallet address.
 */
export function getSdkConfig(sourceAccount?: string): StellarIdentityConfig {
  return {
    rpcUrl:
      process.env.NEXT_PUBLIC_RPC_URL ??
      "https://soroban-testnet.stellar.org",
    networkPassphrase:
      process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ??
      "Test SDF Network ; September 2015",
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
