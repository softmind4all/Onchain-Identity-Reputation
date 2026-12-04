import {
  getAddress,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import type { Signer } from "@stellar-identity/sdk/browser";

export interface WalletConnection {
  address: string;
  network: string;
  networkPassphrase: string;
  sorobanRpcUrl?: string;
}

function freighterError(
  error: { message?: string } | undefined,
  fallback: string
): Error {
  return new Error(error?.message ?? fallback);
}

async function readNetwork(): Promise<WalletConnection> {
  const details = await getNetworkDetails();
  if (details.error) {
    throw freighterError(details.error, "could not read Freighter network");
  }
  return {
    address: "",
    network: details.network,
    networkPassphrase: details.networkPassphrase,
    sorobanRpcUrl: details.sorobanRpcUrl,
  };
}

/** Restores an existing Freighter permission without prompting. */
export async function restoreWallet(): Promise<WalletConnection | null> {
  const status = await isConnected();
  if (!status.isConnected) return null;

  const address = await getAddress();
  if (address.error || !address.address) return null;

  const network = await readNetwork();
  return { ...network, address: address.address };
}

/** Requests Freighter access and returns the connected wallet. */
export async function connectWallet(): Promise<WalletConnection> {
  const status = await isConnected();
  if (!status.isConnected) {
    throw freighterError(
      status.error,
      "Freighter is not installed or is unavailable"
    );
  }

  const access = await requestAccess();
  if (access.error || !access.address) {
    throw freighterError(access.error, "Freighter access was denied");
  }

  const network = await readNetwork();
  return { ...network, address: access.address };
}

/** Freighter has no programmatic disconnect; clearing local state is enough. */
export function disconnectWallet(): void {
  // Intentionally empty: the wallet permission is managed by the extension.
}

export type FreighterSign = (
  transactionXdr: string,
  opts?: { networkPassphrase?: string; address?: string }
) => Promise<{
  signedTxXdr: string;
  signerAddress: string;
  error?: { message?: string };
}>;

/** Adapts Freighter's signTransaction to the SDK's Signer interface. */
export class FreighterSigner implements Signer {
  constructor(
    private readonly address: string,
    private readonly sign: FreighterSign = signTransaction
  ) {}

  publicKey(): string {
    return this.address;
  }

  async signTransaction(
    xdr: string,
    opts: { networkPassphrase: string; address?: string }
  ): Promise<string> {
    const result = await this.sign(xdr, {
      networkPassphrase: opts.networkPassphrase,
      address: opts.address ?? this.address,
    });
    if (result.error || !result.signedTxXdr) {
      throw freighterError(result.error, "Freighter did not sign the transaction");
    }
    return result.signedTxXdr;
  }
}
