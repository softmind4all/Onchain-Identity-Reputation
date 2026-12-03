"use client";

import { useEffect, useState } from "react";
import {
  connectWallet,
  disconnectWallet,
  restoreWallet,
  type WalletConnection,
} from "@/lib/freighter";
import { formatError, shortAddress } from "@/lib/format";

interface Props {
  expectedPassphrase?: string;
  onConnect: (wallet: WalletConnection) => void;
  onDisconnect: () => void;
}

export function WalletConnect({
  expectedPassphrase,
  onConnect,
  onDisconnect,
}: Props) {
  const [wallet, setWallet] = useState<WalletConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const restored = await restoreWallet();
        if (!cancelled && restored) {
          setWallet(restored);
          onConnect(restored);
        }
      } catch {
        // A locked/absent extension is not an error until the user acts.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onConnect]);

  async function handleConnect() {
    setBusy(true);
    setError(null);
    try {
      const connected = await connectWallet();
      setWallet(connected);
      onConnect(connected);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  }

  function handleDisconnect() {
    disconnectWallet();
    setWallet(null);
    onDisconnect();
  }

  const wrongNetwork =
    wallet &&
    expectedPassphrase &&
    wallet.networkPassphrase !== expectedPassphrase;

  return (
    <section
      style={{
        border: "1px solid #d6d9e0",
        borderRadius: 12,
        padding: 16,
        marginBottom: 24,
      }}
    >
      <h2 style={{ marginTop: 0 }}>Wallet</h2>
      {wallet ? (
        <div>
          <p>
            Connected: <strong>{shortAddress(wallet.address)}</strong>{" "}
            <span style={{ color: "#5b6472" }}>
              ({wallet.network})
            </span>
          </p>
          {wrongNetwork && (
            <p role="alert" style={{ color: "#b42318" }}>
              Wrong network. Switch Freighter to the configured network.
            </p>
          )}
          <button onClick={handleDisconnect} type="button">
            Disconnect
          </button>
        </div>
      ) : (
        <div>
          <p>Connect a Stellar wallet to view your identity profile.</p>
          <button onClick={handleConnect} disabled={busy} type="button">
            {busy ? "Connecting…" : "Connect Freighter"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" style={{ color: "#b42318" }}>
          {error}
        </p>
      )}
    </section>
  );
}
