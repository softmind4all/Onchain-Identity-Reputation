import type { StellarIdentityConfig } from "@stellar-identity/sdk/browser";

export interface LendingNetworkConfig {
  name: "testnet" | "mainnet";
  label: string;
  passphrase: string;
  rpcUrl: string;
}

export interface LendingAppConfig extends StellarIdentityConfig {
  network: LendingNetworkConfig;
}

const NETWORKS = {
  testnet: {
    label: "Testnet",
    passphrase: "Test SDF Network ; September 2015",
    defaultRpcUrl: "https://soroban-testnet.stellar.org",
  },
  mainnet: {
    label: "Mainnet",
    passphrase: "Public Global Stellar Network ; September 2015",
    defaultRpcUrl: undefined,
  },
} as const;

function readEnv() {
  return {
    NEXT_PUBLIC_STELLAR_NETWORK: process.env.NEXT_PUBLIC_STELLAR_NETWORK,
    NEXT_PUBLIC_NETWORK_PASSPHRASE:
      process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE,
    NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
    NEXT_PUBLIC_ALLOW_MAINNET: process.env.NEXT_PUBLIC_ALLOW_MAINNET,
    NEXT_PUBLIC_SOULBOUND_CONTRACT: process.env.NEXT_PUBLIC_SOULBOUND_CONTRACT,
    NEXT_PUBLIC_CREDENTIAL_CONTRACT:
      process.env.NEXT_PUBLIC_CREDENTIAL_CONTRACT,
    NEXT_PUBLIC_REPUTATION_CONTRACT:
      process.env.NEXT_PUBLIC_REPUTATION_CONTRACT,
    NEXT_PUBLIC_AGGREGATOR_CONTRACT:
      process.env.NEXT_PUBLIC_AGGREGATOR_CONTRACT,
    NEXT_PUBLIC_SIMULATION_SOURCE_ACCOUNT:
      process.env.NEXT_PUBLIC_SIMULATION_SOURCE_ACCOUNT,
  };
}

export function getLendingConfig(sourceAccount?: string): LendingAppConfig {
  const env = readEnv();
  const rawName = (env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet").toLowerCase();
  if (rawName !== "testnet" && rawName !== "mainnet") {
    throw new Error(
      `NEXT_PUBLIC_STELLAR_NETWORK must be "testnet" or "mainnet", got "${rawName}"`
    );
  }
  const name = rawName as "testnet" | "mainnet";
  const network = NETWORKS[name];
  if (name === "mainnet" && env.NEXT_PUBLIC_ALLOW_MAINNET !== "true") {
    throw new Error(
      "Mainnet is disabled. Set NEXT_PUBLIC_ALLOW_MAINNET=true only if this app is intended for real funds."
    );
  }
  const passphrase =
    env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? network.passphrase;
  if (passphrase !== network.passphrase) {
    throw new Error(
      `Network mismatch: NEXT_PUBLIC_STELLAR_NETWORK=${name} but the passphrase is for a different network.`
    );
  }
  const rpcUrl = env.NEXT_PUBLIC_RPC_URL ?? network.defaultRpcUrl ?? "";
  if (!rpcUrl) {
    throw new Error(
      `NEXT_PUBLIC_RPC_URL is required when NEXT_PUBLIC_STELLAR_NETWORK=${name}.`
    );
  }
  const contracts = {
    soulboundToken: env.NEXT_PUBLIC_SOULBOUND_CONTRACT ?? "",
    credentialRegistry: env.NEXT_PUBLIC_CREDENTIAL_CONTRACT ?? "",
    reputationScore: env.NEXT_PUBLIC_REPUTATION_CONTRACT ?? "",
    identityAggregator: env.NEXT_PUBLIC_AGGREGATOR_CONTRACT ?? "",
  };
  const missing = Object.entries(contracts)
    .filter(([, id]) => !id)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(
      `Contract IDs are not configured: ${missing.join(", ")}. Copy .env.example to .env.local and set the four contract IDs.`
    );
  }
  return {
    network: { name, ...network, rpcUrl },
    rpcUrl,
    networkPassphrase: passphrase,
    sourceAccount: sourceAccount ?? env.NEXT_PUBLIC_SIMULATION_SOURCE_ACCOUNT,
    contracts,
  };
}
