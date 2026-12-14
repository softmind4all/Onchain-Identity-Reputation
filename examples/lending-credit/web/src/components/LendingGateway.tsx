"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CredentialRegistryClient,
  PresentationVerifier,
  createCredentialResolver,
} from "@stellar-identity/sdk/browser";
import { getLendingConfig, type LendingAppConfig } from "@/lib/config";
import {
  createAuthChallenge,
  verifyAuthSignature,
  authSigningMessage,
} from "@/lib/auth-core";
import {
  connectWallet,
  disconnectWallet,
  restoreWallet,
  signWalletMessage,
  type WalletConnection,
} from "@/lib/freighter";
import { loadApplication, type Application } from "@/lib/reads";
import { DisclosurePanel } from "./DisclosurePanel";
import { EligibilityPanel } from "./EligibilityPanel";
import { WalletPanel } from "./WalletPanel";

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function LendingGateway() {
  const [wallet, setWallet] = useState<WalletConnection | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [auth, setAuth] = useState<{
    address: string;
    message: string;
    verifiedAt: number;
  } | null>(null);
  const [application, setApplication] = useState<Application | null>(null);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void restoreWallet()
      .then((restored) => {
        if (!cancelled && restored) setWallet(restored);
      })
      .catch(() => {
        // A missing or locked extension is surfaced when the user connects.
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const configResult = useMemo(() => {
    try {
      return {
        config: getLendingConfig(wallet?.address ?? auth?.address),
        error: null as string | null,
      };
    } catch (err) {
      return { config: null as LendingAppConfig | null, error: formatError(err) };
    }
  }, [wallet?.address, auth?.address]);
  const config = configResult.config;

  const networkMismatch = useMemo(() => {
    if (!wallet || !config) return null;
    if (wallet.networkPassphrase !== config.network.passphrase) {
      return `Wallet is on ${wallet.network} (${wallet.networkPassphrase}) but this app is configured for ${config.network.label} (${config.network.passphrase}).`;
    }
    return null;
  }, [wallet, config]);

  const verifier = useMemo(() => {
    if (!config) return null;
    const sourceAccount = wallet?.address ?? config.sourceAccount;
    const registryConfig = { ...config, sourceAccount };
    const registry = new CredentialRegistryClient(registryConfig);
    return new PresentationVerifier({
      verifier: "lending-demo.verifier",
      resolveCredential: createCredentialResolver(registry),
    });
  }, [config, wallet?.address]);

  const refresh = useCallback(async () => {
    if (!config || !auth || networkMismatch) return;
    setLoading(true);
    setReadError(null);
    try {
      const next = await loadApplication({
        config,
        address: auth.address,
      });
      setApplication(next);
    } catch (err) {
      setReadError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [config, auth, networkMismatch]);

  useEffect(() => {
    if (auth && !networkMismatch) void refresh();
  }, [auth, networkMismatch, refresh]);

  async function handleConnect() {
    setWalletBusy(true);
    setWalletError(null);
    try {
      const connected = await connectWallet();
      setWallet(connected);
      setAuth(null);
      setApplication(null);
    } catch (err) {
      setWalletError(formatError(err));
    } finally {
      setWalletBusy(false);
    }
  }

  function handleDisconnect() {
    disconnectWallet();
    setWallet(null);
    setAuth(null);
    setApplication(null);
    setReadError(null);
    setWalletError(null);
  }

  async function handleAuthenticate() {
    if (!wallet) return;
    if (networkMismatch) {
      setWalletError(networkMismatch);
      return;
    }
    setWalletBusy(true);
    setWalletError(null);
    try {
      const challenge = createAuthChallenge({
        verifier: "lending-demo.verifier",
        address: wallet.address,
      });
      const message = authSigningMessage(challenge);
      const signature = await signWalletMessage(message, {
        address: wallet.address,
        networkPassphrase: wallet.networkPassphrase,
      });
      const verified = verifyAuthSignature({
        challenge,
        address: wallet.address,
        signature,
      });
      if (!verified.ok) throw new Error(verified.error);
      setAuth({
        address: wallet.address,
        message: verified.message,
        verifiedAt: Math.floor(Date.now() / 1000),
      });
    } catch (err) {
      setAuth(null);
      setWalletError(formatError(err));
    } finally {
      setWalletBusy(false);
    }
  }

  return (
    <main>
      <header className="hero">
        <p className="eyebrow">External integration example · Stellar Testnet</p>
        <h1>Lending Access Gateway</h1>
        <p className="lead">
          A lending front end that asks the Onchain Identity protocol for
          verifiable evidence before granting access. It consumes only the
          published <span className="mono">@stellar-identity/sdk</span>, never
          the protocol&apos;s internal apps or backend.
        </p>
      </header>

      {configResult.error ? (
        <p role="alert" className="alert">
          {configResult.error}
        </p>
      ) : null}

      <WalletPanel
        wallet={wallet}
        authenticated={Boolean(auth && wallet && auth.address === wallet.address)}
        authMessage={auth?.message ?? null}
        busy={walletBusy || restoring}
        error={walletError}
        networkMismatch={networkMismatch}
        expectedNetwork={config?.network.label ?? "network not configured"}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onAuthenticate={handleAuthenticate}
      />

      {auth && wallet && auth.address === wallet.address ? (
        <EligibilityPanel
          application={application}
          loading={loading}
          error={readError}
          onRefresh={refresh}
        />
      ) : (
        <section className="card">
          <h2>Lending eligibility</h2>
          <p className="muted">
            Authenticate with Freighter to evaluate the documented lending
            policy against on-chain identity, credentials and reputation.
          </p>
        </section>
      )}

      <DisclosurePanel
        key={wallet?.address ?? "no-wallet"}
        wallet={wallet}
        verifier={verifier}
      />

      <footer className="footer muted small">
        This example is illustrative policy code, not a credit rating or a
        guarantee of repayment. The protocol supplies evidence; the lender owns
        the decision.
      </footer>
    </main>
  );
}
