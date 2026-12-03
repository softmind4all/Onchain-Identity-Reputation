import type { StellarIdentityConfig } from "@stellar-identity/sdk";

export type { StellarIdentityConfig };

/**
 * Returns the SDK config for the current environment.
 * Set contract addresses in .env.local after deployment.
 */
export function getSdkConfig(): StellarIdentityConfig {
  return {
    rpcUrl: process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
    networkPassphrase:
      process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ??
      "Test SDF Network ; September 2015",
    contracts: {
      soulboundToken: process.env.NEXT_PUBLIC_SOULBOUND_CONTRACT ?? "",
      credentialRegistry: process.env.NEXT_PUBLIC_CREDENTIAL_CONTRACT ?? "",
      reputationScore: process.env.NEXT_PUBLIC_REPUTATION_CONTRACT ?? "",
      identityAggregator: process.env.NEXT_PUBLIC_AGGREGATOR_CONTRACT ?? "",
    },
  };
}

export function hasConfiguredContracts(config: StellarIdentityConfig): boolean {
  return Boolean(
    config.contracts.soulboundToken &&
      config.contracts.credentialRegistry &&
      config.contracts.reputationScore &&
      config.contracts.identityAggregator
  );
}
