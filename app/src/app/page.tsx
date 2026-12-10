"use client";

import { useState, useCallback, useMemo } from "react";
import {
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  SoulboundTokenClient,
  type IdentityProfile,
  type Signals,
  type TransactionSigner,
} from "@stellar-identity/sdk";
import { IdentityCard } from "../components/IdentityCard";
import { getSdkConfig, hasConfiguredContracts } from "../lib/config";

type TxState =
  | { status: "idle" }
  | { status: "pending"; label: string }
  | { status: "success"; label: string; hash: string }
  | { status: "error"; message: string };

const STELLAR_ADDR_RE = /^G[A-Z2-7]{55}$/;

export default function Home() {
  const config = useMemo(() => getSdkConfig(), []);
  const contractsReady = hasConfiguredContracts(config);

  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [networkWarning, setNetworkWarning] = useState<string | null>(null);
  const [lookupAddress, setLookupAddress] = useState("");
  const [profile, setProfile] = useState<IdentityProfile | null>(null);
  const [signals, setSignals] = useState<Signals | null>(null);
  const [disputed, setDisputed] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const [credType, setCredType] = useState("KYC");
  const [credVerifyResult, setCredVerifyResult] = useState<boolean | null>(null);
  const [sbtUri, setSbtUri] = useState("ipfs://QmStellarIdentity");
  const [txState, setTxState] = useState<TxState>({ status: "idle" });

  const loadIdentity = useCallback(
    async (address: string) => {
      if (!STELLAR_ADDR_RE.test(address)) {
        setTxState({
          status: "error",
          message: "Invalid Stellar public key (must start with G and be 56 characters)",
        });
        return;
      }
      if (!contractsReady) {
        setTxState({
          status: "error",
          message: "Contract addresses are not configured in .env.local",
        });
        return;
      }
      setLoadingProfile(true);
      setTxState({ status: "idle" });
      try {
        const agg = new IdentityAggregatorClient(config);
        const rep = new ReputationScoreClient(config);
        const [prof, sigs, isDisp] = await Promise.all([
          agg.profile(address),
          rep.signals(address),
          rep.isDisputed(address).catch(() => false),
        ]);
        setProfile(prof);
        setSignals(sigs);
        setDisputed(isDisp);
      } catch (err) {
        setTxState({
          status: "error",
          message: err instanceof Error ? err.message : "Failed to load identity",
        });
      } finally {
        setLoadingProfile(false);
      }
    },
    [config, contractsReady]
  );

  const handleConnect = async () => {
    setTxState({ status: "idle" });
    try {
      const conn = await isConnected();
      if (!conn.isConnected) {
        setTxState({
          status: "error",
          message: "Freighter wallet extension not detected",
        });
        return;
      }
      const access = await requestAccess();
      if (access.error) {
        setTxState({ status: "error", message: String(access.error) });
        return;
      }
      setWalletAddress(access.address);
      setLookupAddress(access.address);
      try {
        const net = await getNetworkDetails();
        if (net?.networkPassphrase && net.networkPassphrase !== config.networkPassphrase) {
          setNetworkWarning(
            `Freighter is on "${net.network}" — switch to Testnet (${config.networkPassphrase}) to sign.`
          );
        } else {
          setNetworkWarning(null);
        }
      } catch {
        setNetworkWarning(null);
      }
      if (contractsReady) {
        await loadIdentity(access.address);
      }
    } catch (err) {
      setTxState({
        status: "error",
        message: err instanceof Error ? err.message : "Wallet connection failed",
      });
    }
  };

  const handleDisconnect = () => {
    setWalletAddress(null);
    setNetworkWarning(null);
    setProfile(null);
    setSignals(null);
    setDisputed(false);
    setCredVerifyResult(null);
    setTxState({ status: "idle" });
  };

  const getFreighterSigner = (): TransactionSigner => {
    if (!walletAddress) {
      throw new Error("Connect Freighter wallet first");
    }
    return {
      publicKey: walletAddress,
      signTransaction: async (xdrString: string) => {
        const signed = await signTransaction(xdrString, {
          networkPassphrase: config.networkPassphrase,
          address: walletAddress,
        });
        if (signed.error) {
          throw new Error(String(signed.error));
        }
        return signed.signedTxXdr;
      },
    };
  };

  const handleVerifyCredential = async () => {
    const target = lookupAddress.trim() || walletAddress;
    if (!target) return;
    try {
      const cr = new CredentialRegistryClient(config);
      const valid = await cr.verify(target, credType);
      setCredVerifyResult(valid);
    } catch (err) {
      setTxState({
        status: "error",
        message: err instanceof Error ? err.message : "Credential verification failed",
      });
    }
  };

  const handleMintSbt = async () => {
    const target = lookupAddress.trim() || walletAddress;
    if (!target) return;
    setTxState({ status: "pending", label: "Minting Soulbound Token..." });
    try {
      const sbt = new SoulboundTokenClient(config);
      const hash = await sbt.mint(getFreighterSigner(), target, sbtUri);
      setTxState({ status: "success", label: "Soulbound Token minted", hash });
      await loadIdentity(target);
    } catch (err) {
      setTxState({
        status: "error",
        message: err instanceof Error ? err.message : "Mint failed",
      });
    }
  };

  return (
    <main style={{ fontFamily: "sans-serif", maxWidth: 680, margin: "48px auto", padding: "0 16px" }}>
      <h1>Stellar Onchain Identity &amp; Reputation</h1>
      <p>
        Connect your Freighter wallet or enter any Stellar address to inspect its soulbound
        token, verifiable credentials, and reputation score.
      </p>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {walletAddress ? (
          <>
            <span>
              Connected: <code>{walletAddress.slice(0, 6)}…{walletAddress.slice(-6)}</code>
            </span>
            <button onClick={handleDisconnect} style={{ padding: "8px 16px" }}>
              Disconnect
            </button>
          </>
        ) : (
          <button onClick={handleConnect} style={{ padding: "10px 20px", fontSize: 15 }}>
            Connect Freighter Wallet
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
        <input
          type="text"
          value={lookupAddress}
          onChange={(e) => setLookupAddress(e.target.value)}
          placeholder="Stellar public key (G...)"
          style={{ flex: 1, padding: "8px 12px" }}
        />
        <button
          onClick={() => lookupAddress && loadIdentity(lookupAddress.trim())}
          disabled={!lookupAddress.trim() || loadingProfile}
          style={{ padding: "8px 16px" }}
        >
          {loadingProfile ? "Loading..." : "Lookup Profile"}
        </button>
      </div>

      {networkWarning && (
        <p style={{ color: "#b45309", marginTop: 12 }}>{networkWarning}</p>
      )}

      {!contractsReady && (
        <p style={{ color: "#b45309", marginTop: 12 }}>
          Contract addresses not set. Configure <code>NEXT_PUBLIC_*_CONTRACT</code> in{" "}
          <code>.env.local</code>.
        </p>
      )}

      {txState.status === "pending" && (
        <p style={{ color: "#1d4ed8", marginTop: 12 }}>{txState.label}</p>
      )}
      {txState.status === "success" && (
        <p style={{ color: "#15803d", marginTop: 12 }}>
          {txState.label} — tx: <code>{txState.hash}</code>
        </p>
      )}
      {txState.status === "error" && (
        <p style={{ color: "#b91c1c", marginTop: 12 }}>Error: {txState.message}</p>
      )}

      {profile && <IdentityCard profile={profile} signals={signals} disputed={disputed} />}

      {contractsReady && (
        <section style={{ marginTop: 24, display: "grid", gap: 16 }}>
          <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: 16 }}>
            <h3 style={{ marginTop: 0 }}>Verify Credential</h3>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                value={credType}
                onChange={(e) => setCredType(e.target.value)}
                placeholder="Credential type (e.g. KYC)"
                style={{ flex: 1, padding: "8px 12px" }}
              />
              <button onClick={handleVerifyCredential} style={{ padding: "8px 16px" }}>
                Verify
              </button>
            </div>
            {credVerifyResult !== null && (
              <p style={{ marginBottom: 0 }}>
                Status: {credVerifyResult ? "✓ Valid" : "✗ Not found or expired"}
              </p>
            )}
          </div>

          {walletAddress && (
            <div style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: 16 }}>
              <h3 style={{ marginTop: 0 }}>Register Identity (Admin Mint SBT)</h3>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  value={sbtUri}
                  onChange={(e) => setSbtUri(e.target.value)}
                  placeholder="DID / IPFS URI"
                  style={{ flex: 1, padding: "8px 12px" }}
                />
                <button onClick={handleMintSbt} style={{ padding: "8px 16px" }}>
                  Mint SBT
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
