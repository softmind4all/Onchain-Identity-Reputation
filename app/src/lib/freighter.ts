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

/**
 * Freighter's extension messaging can hang indefinitely when the extension is
 * absent or the page is sandboxed. Fail fast with an actionable message
 * instead of leaving the button stuck on "Connecting…".
 */
const BRIDGE_TIMEOUT_MS = 4_000;

/**
 * Approving a connection is a human step: the user has to open the extension
 * and click Connect. A 4 s bridge timeout would abort that before they can
 * act, so the approval gets its own, longer limit.
 */
const APPROVAL_TIMEOUT_MS = 120_000;

function withTimeout<T>(
  promise: Promise<T>,
  message: string,
  ms = BRIDGE_TIMEOUT_MS
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      // Do not keep a Node process alive for this timer.
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    }),
  ]);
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
  const status = await withTimeout(
    isConnected(),
    "Freighter did not respond"
  ).catch(() => null);
  if (!status?.isConnected) return null;

  const address = await getAddress();
  if (address.error || !address.address) return null;

  const network = await readNetwork();
  return { ...network, address: address.address };
}

/** Requests Freighter access and returns the connected wallet. */
export async function connectWallet(): Promise<WalletConnection> {
  const status = await withTimeout(
    isConnected(),
    "Freighter is not installed, is locked, or did not respond. Install or unlock the extension and try again."
  ).catch((err: unknown) => {
    throw err instanceof Error
      ? err
      : new Error("Freighter did not respond");
  });
  if (!status.isConnected) {
    throw freighterError(
      status.error,
      "Freighter is not installed or is unavailable"
    );
  }

  const access = await withTimeout(
    requestAccess(),
    "Freighter did not return access in time. Unlock the extension and try again.",
    APPROVAL_TIMEOUT_MS
  );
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
