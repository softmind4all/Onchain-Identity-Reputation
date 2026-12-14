import {
  getAddress,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signMessage,
} from "@stellar/freighter-api";
import { normalizeSignedMessage } from "./auth-core";

export interface WalletConnection {
  address: string;
  network: string;
  networkPassphrase: string;
  sorobanRpcUrl?: string;
}

const BRIDGE_TIMEOUT_MS = 4_000;
const APPROVAL_TIMEOUT_MS = 120_000;

function freighterError(
  error: { message?: string } | undefined,
  fallback: string
): Error {
  return new Error(error?.message ?? fallback);
}

function withTimeout<T>(
  promise: Promise<T>,
  message: string,
  ms = BRIDGE_TIMEOUT_MS
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    }),
  ]);
}

async function readNetwork(): Promise<Omit<WalletConnection, "address">> {
  const details = await getNetworkDetails();
  if (details.error) {
    throw freighterError(details.error, "could not read Freighter network");
  }
  return {
    network: details.network,
    networkPassphrase: details.networkPassphrase,
    sorobanRpcUrl: details.sorobanRpcUrl,
  };
}

export async function restoreWallet(): Promise<WalletConnection | null> {
  const status = await withTimeout(isConnected(), "Freighter did not respond")
    .catch(() => null);
  if (!status?.isConnected) return null;
  const address = await getAddress();
  if (address.error || !address.address) return null;
  const network = await readNetwork();
  return { ...network, address: address.address };
}

export async function connectWallet(): Promise<WalletConnection> {
  const status = await withTimeout(
    isConnected(),
    "Freighter is not installed, is locked, or did not respond. Install or unlock the extension and try again."
  );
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

export function disconnectWallet(): void {
  // Freighter permissions are managed by the extension.
}

export async function signWalletMessage(
  message: string,
  opts: { address: string; networkPassphrase: string }
): Promise<Uint8Array> {
  const result = await withTimeout(
    signMessage(message, {
      address: opts.address,
      networkPassphrase: opts.networkPassphrase,
    }),
    "Freighter did not return a signature in time.",
    APPROVAL_TIMEOUT_MS
  );
  if (result.error || result.signedMessage == null) {
    throw freighterError(result.error, "Freighter did not sign the message");
  }
  if (result.signerAddress && result.signerAddress !== opts.address) {
    throw new Error("Freighter signed with a different account");
  }
  return normalizeSignedMessage(result.signedMessage);
}
