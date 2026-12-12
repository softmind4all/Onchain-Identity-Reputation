"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  ReputationScoreClient,
  SoulboundTokenClient,
  type IdentityProfile,
  type Signals,
  type TransactionResult,
} from "@stellar-identity/sdk/browser";
import { buildSaltedCommitmentHex } from "@/lib/commitment";
import { getNetworkConfig, getSdkConfig } from "@/lib/config";
import { walletMatchesNetwork, type NetworkConfig } from "@/lib/network";
import {
  FreighterSigner,
  type WalletConnection,
} from "@/lib/freighter";
import {
  formatError,
  formatScore,
  parseContentHash,
} from "@/lib/format";
import { IdentityCard } from "./IdentityCard";
import { CredentialTable } from "./CredentialTable";
import { ReputationPanel } from "./ReputationPanel";
import { WalletConnect } from "./WalletConnect";
import {
  checkCredential,
  isAuthorizedIssuer,
  loadSnapshot,
  type CredentialView,
  type Snapshot,
} from "@/lib/reads";

interface TxState {
  status: "idle" | "pending" | "success" | "error";
  label?: string;
  hash?: string;
  ledger?: number;
  error?: string;
}

const network = (() => {
  try {
    return { config: getNetworkConfig(), error: null as string | null };
  } catch (err) {
    return {
      config: null as NetworkConfig | null,
      error: formatError(err),
    };
  }
})();

export function IdentityDashboard() {
  const [wallet, setWallet] = useState<WalletConnection | null>(null);
  const [profile, setProfile] = useState<IdentityProfile | null>(null);
  const [signals, setSignals] = useState<Signals | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [authorizedIssuer, setAuthorizedIssuer] = useState<boolean | null>(null);
  const [credentialCheck, setCredentialCheck] = useState<CredentialView | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<TxState>({ status: "idle" });

  const [uri, setUri] = useState("ipfs://");
  const [subject, setSubject] = useState("");
  const [credentialType, setCredentialType] = useState("KYC");
  const [contentHash, setContentHash] = useState("");
  const [expiryDays, setExpiryDays] = useState(0);
  const [documentText, setDocumentText] = useState("");
  const [saltHex, setSaltHex] = useState<string | null>(null);
  const [verification, setVerification] = useState<boolean | null>(
    null
  );

  const networkMismatch = Boolean(
    wallet &&
      network.config &&
      !walletMatchesNetwork(wallet, network.config.passphrase)
  );

  const clients = useMemo(() => {
    if (!wallet || !network.config || networkMismatch) return null;
    const config = getSdkConfig(wallet.address);
    return {
      config,
      signer: new FreighterSigner(wallet.address),
      soulbound: new SoulboundTokenClient(config),
      credentials: new CredentialRegistryClient(config),
      reputation: new ReputationScoreClient(config),
      aggregator: new IdentityAggregatorClient(config),
    };
  }, [wallet, networkMismatch]);

  const refresh = useCallback(async () => {
    if (!clients || !wallet) return;
    setLoading(true);
    setError(null);
    try {
      const next = await loadSnapshot(wallet.address);
      setSnapshot(next);
      setProfile(next.profile);
      setSignals(next.reputation.signals);
      setAuthorizedIssuer(
        await isAuthorizedIssuer(wallet.address).catch(() => false)
      );
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [clients, wallet]);

  useEffect(() => {
    if (wallet) setSubject(wallet.address);
    void refresh();
  }, [refresh, wallet]);

  const run = useCallback(
    async (
      label: string,
      action: () => Promise<TransactionResult<unknown>>
    ) => {
      setTx({ status: "pending", label });
      try {
        const result = await action();
        setTx({
          status: "success",
          label,
          hash: result.hash,
          ledger: result.ledger,
        });
        await refresh();
      } catch (err) {
        setTx({
          status: "error",
          label,
          error: formatError(err),
        });
      }
    },
    [refresh]
  );

  function handleDisconnect() {
    setWallet(null);
    setProfile(null);
    setSignals(null);
    setSnapshot(null);
    setAuthorizedIssuer(null);
    setCredentialCheck(null);
    setVerification(null);
    setTx({ status: "idle" });
  }

  async function handleMint(e: React.FormEvent) {
    e.preventDefault();
    if (!clients || !wallet) return;
    await run("Register identity", () =>
      clients.soulbound.mint(clients.signer, wallet.address, uri.trim())
    );
  }

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    if (!clients || !wallet) return;
    let hash: Uint8Array;
    try {
      hash = parseContentHash(contentHash);
    } catch (err) {
      setTx({
        status: "error",
        label: "Issue credential",
        error: formatError(err),
      });
      return;
    }
    const expiresAt =
      expiryDays > 0
        ? BigInt(
            Math.floor(Date.now() / 1000) + expiryDays * 86_400
          )
        : 0n;
    await run("Issue credential", () =>
      clients.credentials.issue(
        clients.signer,
        wallet.address,
        subject.trim(),
        credentialType.trim(),
        hash,
        expiresAt
      )
    );
  }

  async function handleGenerateCommitment() {
    if (!wallet) return;
    if (!documentText.trim()) {
      setTx({
        status: "error",
        label: "Generate commitment",
        error: "provide the canonical off-chain document first",
      });
      return;
    }
    try {
      const expiresAt =
        expiryDays > 0
          ? BigInt(
              Math.floor(Date.now() / 1000) + expiryDays * 86_400
            )
          : 0n;
      const commitment = await buildSaltedCommitmentHex({
        issuer: wallet.address,
        subject: subject.trim(),
        credentialType: credentialType.trim(),
        expiresAt,
        document: documentText,
      });
      setContentHash(commitment.commitmentHex);
      setSaltHex(commitment.saltHex);
      setTx({ status: "idle" });
    } catch (err) {
      setTx({
        status: "error",
        label: "Generate commitment",
        error: formatError(err),
      });
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!clients) return;
    try {
      const result = await checkCredential(subject.trim(), credentialType.trim());
      setCredentialCheck(result);
      setVerification(result.status === "valid");
    } catch (err) {
      setTx({
        status: "error",
        label: "Verify credential",
        error: formatError(err),
      });
    }
  }

  async function handleRevokeCredential() {
    if (!clients || !wallet) return;
    await run("Revoke credential", () =>
      clients.credentials.revoke(
        clients.signer,
        wallet.address,
        subject.trim(),
        credentialType.trim()
      )
    );
  }

  async function handleRevokeIdentity() {
    if (!clients || !wallet) return;
    await run("Revoke identity", () =>
      clients.soulbound.revoke(clients.signer, wallet.address)
    );
  }

  const inputStyle = {
    display: "block",
    width: "100%",
    padding: 8,
    marginTop: 4,
    marginBottom: 12,
  } as const;

  if (!network.config) {
    return (
      <div role="alert" style={{ color: "#b42318" }}>
        <p>
          <strong>Network configuration error</strong>
        </p>
        <p>{network.error}</p>
        <p>
          Fix NEXT_PUBLIC_STELLAR_NETWORK, NEXT_PUBLIC_NETWORK_PASSPHRASE and
          NEXT_PUBLIC_RPC_URL before using this build.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p>
        Network: <strong>{network.config.label}</strong>
        {network.config.name === "mainnet" && (
          <span style={{ color: "#b42318" }}>
            {" "}
            — Mainnet uses real funds.
          </span>
        )}
      </p>

      <WalletConnect
        expectedPassphrase={network.config.passphrase}
        expectedNetworkLabel={network.config.label}
        onConnect={setWallet}
        onDisconnect={handleDisconnect}
      />

      {wallet && networkMismatch && (
        <p role="alert" style={{ color: "#b42318" }}>
          This wallet is on {wallet.network}. Switch it to{" "}
          {network.config.label} and reconnect.
        </p>
      )}

      {wallet && (
        <>
          {loading && <p>Loading identity profile…</p>}
          {error && (
            <p role="alert" style={{ color: "#b42318" }}>
              {error}
            </p>
          )}

          {profile && (
            <section style={{ marginBottom: 24 }}>
              <IdentityCard profile={profile} />
              {signals && (
                <div style={{ marginTop: 12 }}>
                  <p>
                    <strong>Score:</strong>{" "}
                    {formatScore(profile.reputationScore)}
                  </p>
                  <ul>
                    <li>Tx volume: {signals.txVolume}</li>
                    <li>
                      Credentials: {signals.credentialCount}
                    </li>
                    <li>
                      Governance signal: {signals.governanceVotes}
                    </li>
                    <li>Account age: {signals.accountAgeDays}</li>
                    <li>
                      DeFi interactions: {signals.defiInteractions}
                    </li>
                  </ul>
                </div>
              )}
            </section>
          )}

          {snapshot && (
            <ReputationPanel
              reputation={snapshot.reputation}
              capabilities={snapshot.capabilities}
            />
          )}

          {snapshot && (
            <section
              style={{
                border: "1px solid #d6d9e0",
                borderRadius: 12,
                padding: 16,
                marginBottom: 24,
              }}
            >
              <h2 style={{ marginTop: 0 }}>Your credentials</h2>
              <p style={{ fontSize: 13, color: "#5b6472", marginTop: 0 }}>
                {snapshot.credentialCountOnChain} active credential
                {snapshot.credentialCountOnChain === 1 ? "" : "s"} counted on
                chain. Types come from recent contract events; a credential
                issued earlier than the RPC retention window will not be listed
                automatically.
              </p>
              <CredentialTable credentials={snapshot.credentials} />
            </section>
          )}

          {tx.status !== "idle" && (
            <div
              role="status"
              style={{
                padding: 12,
                borderRadius: 8,
                background:
                  tx.status === "error" ? "#fef3f2" : "#f2f6ff",
                marginBottom: 16,
              }}
            >
              <strong>{tx.label}</strong>:{" "}
              {tx.status === "pending" && "pending…"}
              {tx.status === "success" && "confirmed"}
              {tx.status === "error" && tx.error}
              {tx.hash && (
                <div style={{ marginTop: 4 }}>
                  <code>{tx.hash}</code>
                  {tx.ledger ? ` (ledger ${tx.ledger})` : ""}
                </div>
              )}
            </div>
          )}

          <section
            style={{
              border: "1px solid #d6d9e0",
              borderRadius: 12,
              padding: 16,
              marginBottom: 24,
            }}
          >
            <h2 style={{ marginTop: 0 }}>
              Identity registration (contract admin only)
            </h2>
            <p style={{ fontSize: 13, color: "#5b6472" }}>
              The soulbound token contract lets only its admin mint an identity.
              Registration is therefore operator-issued today, not self-service.
              If you are not the admin wallet, the contract will reject the
              transaction. There is no self-service recovery or wallet
              migration in the deployed contract.
            </p>
            <form onSubmit={handleMint}>
              <label>
                DID / metadata URI
                <input
                  style={inputStyle}
                  value={uri}
                  onChange={(e) => setUri(e.target.value)}
                  required
                />
              </label>
              <button type="submit">Mint soulbound identity</button>
            </form>
            {profile?.hasSoulbound && (
              <button
                type="button"
                onClick={handleRevokeIdentity}
                style={{ marginTop: 8 }}
              >
                Revoke my soulbound identity
              </button>
            )}
          </section>

          <section
            style={{
              border: "1px solid #d6d9e0",
              borderRadius: 12,
              padding: 16,
              marginBottom: 24,
            }}
          >
            <h2 style={{ marginTop: 0 }}>
              Credential issuance (authorized issuers only)
            </h2>
            {authorizedIssuer === false && (
              <p style={{ color: "#b54708", fontSize: 13 }}>
                This wallet is not a whitelisted issuer. The form is shown so
                you can see the workflow, but the contract will reject the
                transaction.
              </p>
            )}
            {authorizedIssuer === true && (
              <p style={{ color: "#027a48", fontSize: 13 }}>
                This wallet is a whitelisted issuer.
              </p>
            )}
            <form onSubmit={handleIssue}>
              <label>
                Subject address
                <input
                  style={inputStyle}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />
              </label>
              <label>
                Credential type
                <input
                  style={inputStyle}
                  value={credentialType}
                  onChange={(e) => setCredentialType(e.target.value)}
                  required
                />
              </label>
              <label>
                Off-chain document (canonical JSON)
                <textarea
                  style={{ ...inputStyle, minHeight: 72 }}
                  value={documentText}
                  onChange={(e) => setDocumentText(e.target.value)}
                  placeholder='{"name":"Ada","country":"GB"}'
                />
              </label>
              <button
                type="button"
                onClick={handleGenerateCommitment}
                style={{ marginBottom: 12 }}
              >
                Generate salted commitment
              </button>
              {saltHex && (
                <p role="note" style={{ fontSize: 13 }}>
                  Salt (store with the off-chain document; never submit it on
                  chain): <code>{saltHex}</code>
                </p>
              )}
              <label>
                Content hash (64 hex characters)
                <input
                  style={inputStyle}
                  value={contentHash}
                  onChange={(e) => setContentHash(e.target.value)}
                  placeholder="Salted commitment or SHA-256"
                  required
                />
              </label>
              <label>
                Expiry in days (0 = never)
                <input
                  style={inputStyle}
                  type="number"
                  min={0}
                  value={expiryDays}
                  onChange={(e) =>
                    setExpiryDays(Number(e.target.value))
                  }
                />
              </label>
              <button type="submit">Issue credential</button>
            </form>
            <button
              type="button"
              onClick={handleRevokeCredential}
              style={{ marginTop: 8 }}
            >
              Revoke credential
            </button>
          </section>

          <section
            style={{
              border: "1px solid #d6d9e0",
              borderRadius: 12,
              padding: 16,
            }}
          >
            <h2 style={{ marginTop: 0 }}>Verify a credential</h2>
            <form onSubmit={handleVerify}>
              <button type="submit">Verify credential</button>
            </form>
            {credentialCheck && (
              <div role="status" style={{ fontSize: 13 }}>
                <p style={{ marginBottom: 4 }}>
                  Result:{" "}
                  <strong>{credentialCheck.status}</strong>
                </p>
                <p style={{ marginTop: 0, color: "#5b6472" }}>
                  {credentialCheck.status === "valid" &&
                    "The credential exists on chain and has not expired."}
                  {credentialCheck.status === "expired" &&
                    "The credential exists but its expiry time has passed, so the contract reports it as invalid."}
                  {credentialCheck.status === "absent" &&
                    "No live credential of this type. It was never issued, or it was revoked."}
                </p>
                {credentialCheck.issuer && (
                  <p style={{ marginTop: 0 }}>
                    Issuer: <code>{credentialCheck.issuer}</code>
                  </p>
                )}
                {credentialCheck.expiresAt ? (
                  <p style={{ marginTop: 0 }}>
                    Expires:{" "}
                    {new Date(credentialCheck.expiresAt * 1000).toISOString()}
                  </p>
                ) : null}
              </div>
            )}
            {verification !== null && !credentialCheck && (
              <p>
                Result:{" "}
                <strong>
                  {verification ? "valid" : "not valid"}
                </strong>
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
