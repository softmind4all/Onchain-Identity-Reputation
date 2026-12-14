"use client";

import type { WalletConnection } from "@/lib/freighter";

export function WalletPanel({
  wallet,
  authenticated,
  authMessage,
  busy,
  error,
  networkMismatch,
  expectedNetwork,
  onConnect,
  onDisconnect,
  onAuthenticate,
}: {
  wallet: WalletConnection | null;
  authenticated: boolean;
  authMessage: string | null;
  busy: boolean;
  error: string | null;
  networkMismatch: string | null;
  expectedNetwork: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onAuthenticate: () => void;
}) {
  return (
    <section className="card" aria-labelledby="wallet-heading">
      <div className="row-between">
        <div>
          <h2 id="wallet-heading">Wallet</h2>
          <p className="muted">
            Connect Freighter, then authenticate by signing a SEP-53 challenge.
            No transaction or payment is signed by this app.
          </p>
        </div>
        <span className="badge">{expectedNetwork}</span>
      </div>
      {error ? (
        <p role="alert" className="alert">
          {error}
        </p>
      ) : null}
      {!wallet ? (
        <button type="button" onClick={onConnect} disabled={busy}>
          {busy ? "Connecting…" : "Connect Freighter"}
        </button>
      ) : (
        <div className="stack">
          <dl className="grid">
            <div>
              <dt>Address</dt>
              <dd className="mono">{wallet.address}</dd>
            </div>
            <div>
              <dt>Wallet network</dt>
              <dd>{wallet.network}</dd>
            </div>
            <div>
              <dt>Authentication</dt>
              <dd>
                {authenticated ? (
                  <span className="pill ok">Authenticated (SEP-53)</span>
                ) : (
                  <span className="pill warn">Not authenticated</span>
                )}
              </dd>
            </div>
          </dl>
          {networkMismatch ? (
            <p role="alert" className="alert">
              {networkMismatch}
            </p>
          ) : null}
          <div className="actions">
            {!authenticated ? (
              <button
                type="button"
                onClick={onAuthenticate}
                disabled={busy || Boolean(networkMismatch)}
              >
                {busy ? "Waiting for signature…" : "Sign in with Freighter"}
              </button>
            ) : null}
            <button
              type="button"
              className="secondary"
              onClick={onDisconnect}
              disabled={busy}
            >
              Disconnect
            </button>
          </div>
          {authMessage ? (
            <details>
              <summary>Signed authentication message</summary>
              <pre>{authMessage}</pre>
            </details>
          ) : null}
        </div>
      )}
    </section>
  );
}
