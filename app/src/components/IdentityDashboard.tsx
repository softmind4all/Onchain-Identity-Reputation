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
import { DisputePanel } from "./DisputePanel";
import { ReputationPanel } from "./ReputationPanel";
import { WalletConnect } from "./WalletConnect";
import {
  checkCredential,
  checkTransactionStatus,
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

interface TxLogEntry {
  label: string;
  hash: string;
  ledger?: number;
  at: number;
  rpcStatus?: string;
}

const TX_LOG_KEY = "oir.transaction-log.v1";

function readTxLog(): TxLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TX_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is TxLogEntry =>
          Boolean(entry) &&
          typeof (entry as TxLogEntry).label === "string" &&
          typeof (entry as TxLogEntry).hash === "string"
      )
      .slice(0, 25);
  } catch {
    return [];
  }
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
  const [renewalDays, setRenewalDays] = useState(365);
  const [issuerAdminAddress, setIssuerAdminAddress] = useState("");
  const [recoveryNewOwner, setRecoveryNewOwner] = useState("");
  const [recoveryXdr, setRecoveryXdr] = useState("");
  const [txLog, setTxLog] = useState<TxLogEntry[]>([]);

  useEffect(() => {
    setTxLog(readTxLog());
  }, []);

  function rememberTx(entry: TxLogEntry) {
    setTxLog((previous) => {
      const next = [entry, ...previous.filter((item) => item.hash !== entry.hash)].slice(0, 25);
      try {
        window.localStorage.setItem(TX_LOG_KEY, JSON.stringify(next));
      } catch {
        // localStorage can be unavailable in privacy modes; the in-memory log
        // still shows the result for this session.
      }
      return next;
    });
  }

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
        rememberTx({
          label,
          hash: result.hash,
          ledger: result.ledger,
          at: Date.now(),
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
    setCredentialCheck(null);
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

  async function handleRenewCredential() {
    if (!clients || !wallet) return;
    const newExpiresAt =
      renewalDays > 0
        ? BigInt(Math.floor(Date.now() / 1000) + renewalDays * 86_400)
        : 0n;
    await run("Renew credential", () =>
      clients.credentials.renew(
        clients.signer,
        wallet.address,
        subject.trim(),
        credentialType.trim(),
        newExpiresAt
      )
    );
  }

  async function handleSuspendIssuer(suspend: boolean) {
    if (!clients || !wallet) return;
    const target = issuerAdminAddress.trim();
    if (!target) {
      setTx({ status: "error", label: "Issuer status", error: "provide an issuer address" });
      return;
    }
    await run(suspend ? "Suspend issuer" : "Resume issuer", () =>
      suspend
        ? clients.credentials.suspendIssuer(clients.signer, target)
        : clients.credentials.resumeIssuer(clients.signer, target)
    );
  }

  async function handlePrepareRecovery() {
    if (!clients || !wallet) return;
    const newOwner = recoveryNewOwner.trim();
    if (!newOwner) {
      setTx({ status: "error", label: "Prepare recovery", error: "provide the new owner address" });
      return;
    }
    setTx({ status: "pending", label: "Prepare recovery" });
    try {
      const prepared = await clients.soulbound.prepareBeginRecovery(
        wallet.address,
        subject.trim(),
        newOwner
      );
      setRecoveryXdr(prepared);
      setTx({ status: "success", label: "Prepare recovery" });
    } catch (err) {
      setTx({ status: "error", label: "Prepare recovery", error: formatError(err) });
    }
  }

  async function handleSignRecoveryAsNewOwner() {
    if (!clients || !wallet) return;
    const prepared = recoveryXdr.trim();
    if (!prepared) {
      setTx({ status: "error", label: "Sign as new owner", error: "prepare or paste a recovery transaction first" });
      return;
    }
    const newOwner = recoveryNewOwner.trim();
    if (newOwner && wallet.address !== newOwner) {
      setTx({
        status: "error",
        label: "Sign as new owner",
        error: "connect the new owner wallet in Freighter before signing",
      });
      return;
    }
    setTx({ status: "pending", label: "Sign as new owner" });
    try {
      const signed = await clients.soulbound.signBeginRecoveryAuth(
        prepared,
        clients.signer
      );
      setRecoveryXdr(signed);
      setTx({ status: "success", label: "Sign as new owner" });
    } catch (err) {
      setTx({ status: "error", label: "Sign as new owner", error: formatError(err) });
    }
  }

  async function handleSubmitPreparedRecovery() {
    if (!clients || !wallet) return;
    const prepared = recoveryXdr.trim();
    if (!prepared) {
      setTx({ status: "error", label: "Submit recovery", error: "prepare or paste a recovery transaction first" });
      return;
    }
    await run("Submit recovery", async () => {
      const result = await clients.soulbound.submitBeginRecovery(
        clients.signer,
        prepared
      );
      setRecoveryXdr("");
      return result;
    });
  }

  async function handleCancelRecovery() {
    if (!clients || !wallet) return;
    await run("Cancel recovery", () =>
      clients.soulbound.cancelRecovery(
        clients.signer,
        wallet.address,
        subject.trim()
      )
    );
  }

  async function handleCompleteRecovery() {
    if (!clients || !wallet) return;
    await run("Complete recovery", () =>
      clients.soulbound.completeRecovery(clients.signer, subject.trim())
    );
  }

  async function handleChallengeDispute(target: string) {
    if (!clients || !wallet) return;
    await run("Open reputation dispute", () =>
      clients.reputation.challenge(clients.signer, wallet.address, target)
    );
  }

  async function handleResolveDispute(target: string, clearSignals: boolean) {
    if (!clients || !wallet) return;
    await run("Resolve reputation dispute", () =>
      clients.reputation.resolveDispute(
        clients.signer,
        target,
        clearSignals
      )
    );
  }

  async function handleResolveDisputeWithCorrection(
    target: string,
    clearSignals: boolean,
    reason: string,
    evidenceHash: Uint8Array
  ) {
    if (!clients || !wallet) return;
    await run("Resolve dispute with correction", () =>
      clients.reputation.resolveDisputeWithCorrection(
        clients.signer,
        target,
        clearSignals,
        reason,
        evidenceHash
      )
    );
  }

  async function handleCheckTx(hash: string) {
    try {
      const status = await checkTransactionStatus(hash);
      const value = `${status.status}${status.ledger ? ` (ledger ${status.ledger})` : ""}`;
      setTxLog((previous) => {
        const next = previous.map((entry) =>
          entry.hash === hash ? { ...entry, rpcStatus: value } : entry
        );
        try {
          window.localStorage.setItem(TX_LOG_KEY, JSON.stringify(next));
        } catch {
          // ignore storage failure
        }
        return next;
      });
    } catch (err) {
      setTx({ status: "error", label: "Transaction status", error: formatError(err) });
    }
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
            <DisputePanel
              available={snapshot.capabilities.dispute}
              disputed={snapshot.reputation.disputed}
              defaultSubject={wallet.address}
              disabled={tx.status === "pending"}
              onChallenge={handleChallengeDispute}
              onResolve={handleResolveDispute}
              onResolveWithCorrection={handleResolveDisputeWithCorrection}
              onError={(label, message) =>
                setTx({ status: "error", label, error: message })
              }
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
                chain. Types come from the on-chain type getter when available,
                otherwise recent contract events.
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
              transaction. Wallet recovery is admin-initiated with a mandatory
              delay; see the Recovery section below.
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
            <div style={{ marginTop: 16, borderTop: "1px solid #eaecf0", paddingTop: 12 }}>
              <h3 style={{ marginTop: 0 }}>Renew credential (issuing issuer only)</h3>
              <label>
                New expiry in days (0 = never)
                <input
                  style={inputStyle}
                  type="number"
                  min={0}
                  value={renewalDays}
                  onChange={(e) => setRenewalDays(Number(e.target.value))}
                />
              </label>
              <button type="button" onClick={handleRenewCredential}>
                Renew credential
              </button>
              <div style={{ marginTop: 16 }}>
                <h3 style={{ marginTop: 0 }}>Issuer suspension (admin only)</h3>
                <label>
                  Issuer address
                  <input
                    style={inputStyle}
                    value={issuerAdminAddress}
                    onChange={(e) => setIssuerAdminAddress(e.target.value)}
                    placeholder="G..."
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleSuspendIssuer(true)}
                  style={{ marginRight: 8 }}
                >
                  Suspend issuer
                </button>
                <button type="button" onClick={() => handleSuspendIssuer(false)}>
                  Resume issuer
                </button>
              </div>
            </div>
          </section>

          <section
            style={{
              border: "1px solid #d6d9e0",
              borderRadius: 12,
              padding: 16,
              marginBottom: 24,
            }}
          >
            <h2 style={{ marginTop: 0 }}>Identity recovery</h2>
            <p style={{ fontSize: 13, color: "#5b6472" }}>
              Recovery transfers the soulbound token to a new owner after the
              configured delay. Starting a recovery requires the admin and the
              new owner to authorize the transaction; the admin can complete it
              once the delay has elapsed. The old owner or admin can cancel
              while it is pending. The dual-auth form below works when the
              contract admin is a direct Stellar account (for example
              Deployment 4); when the admin is the timelock contract, admin
              calls must be scheduled through the timelock.
            </p>
            {snapshot?.recovery ? (
              <div style={{ fontSize: 13 }}>
                <p>
                  Pending recovery to <code>{snapshot.recovery.newOwner}</code>
                  {" "}— executable at{" "}
                  {new Date(Number(snapshot.recovery.executableAt) * 1000).toISOString()}
                </p>
                <button
                  type="button"
                  onClick={handleCancelRecovery}
                  style={{ marginRight: 8 }}
                >
                  Cancel recovery
                </button>
                <button type="button" onClick={handleCompleteRecovery}>
                  Complete recovery
                </button>
              </div>
            ) : (
              <p style={{ fontSize: 13 }}>No pending recovery request.</p>
            )}
            <label style={{ display: "block", marginTop: 12 }}>
              New owner address
              <input
                style={inputStyle}
                value={recoveryNewOwner}
                onChange={(e) => setRecoveryNewOwner(e.target.value)}
                placeholder="G..."
              />
            </label>
            <ol style={{ fontSize: 13, paddingLeft: 18 }}>
              <li>
                Connected as admin: prepare the transaction.
              </li>
              <li>
                Switch Freighter to the new owner account, reconnect, and sign
                the authorization entry.
              </li>
              <li>
                Switch Freighter back to the admin account, reconnect, and
                submit.
              </li>
            </ol>
            <label style={{ display: "block", marginTop: 8 }}>
              Prepared recovery transaction XDR
              <textarea
                style={{ ...inputStyle, minHeight: 96, fontFamily: "monospace", fontSize: 11 }}
                value={recoveryXdr}
                onChange={(e) => setRecoveryXdr(e.target.value)}
                placeholder="Prepared XDR appears here and can be copied between accounts"
              />
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={handlePrepareRecovery}>
                1. Prepare recovery request (admin)
              </button>
              <button type="button" onClick={handleSignRecoveryAsNewOwner}>
                2. Sign as new owner
              </button>
              <button type="button" onClick={handleSubmitPreparedRecovery}>
                3. Submit with admin
              </button>
            </div>
          </section>

          <section
            style={{
              border: "1px solid #d6d9e0",
              borderRadius: 12,
              padding: 16,
              marginBottom: 24,
            }}
          >
            <h2 style={{ marginTop: 0 }}>History and transaction tracking</h2>
            <h3>Recent contract events</h3>
            {snapshot && snapshot.historyEvents.length > 0 ? (
              <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                {snapshot.historyEvents.slice(0, 12).map((event, index) => (
                  <li key={`${event.txHash ?? event.ledger}-${event.kind}-${index}`}>
                    <strong>{event.kind}</strong> on {event.contract} (ledger {event.ledger})
                    {event.txHash ? <> — <code>{event.txHash}</code></> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ fontSize: 13 }}>
                No recent events in the RPC retention window. Soroban RPC prunes
                events after roughly 7 days on public Testnet.
              </p>
            )}
            {snapshot && snapshot.reputation.scoreHistory.length > 0 && (
              <>
                <h3>Reputation score history</h3>
                <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                  {snapshot.reputation.scoreHistory.slice(-10).map((item) => (
                    <li key={`${item.oracle}-${item.nonce}`}>
                      oracle {item.oracle.slice(0, 4)}…{item.oracle.slice(-4)} · nonce{" "}
                      {item.nonce.toString()} · submitted {item.submittedScore} →
                      aggregate {item.aggregateScore}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {snapshot && snapshot.reputation.corrections.length > 0 && (
              <>
                <h3>Dispute corrections</h3>
                <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                  {snapshot.reputation.corrections.map((item, index) => (
                    <li key={`${item.resolvedAt}-${index}`}>
                      {item.reason} ({item.priorScore} → {item.newScore})
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>Submitted transactions</h3>
            {txLog.length > 0 ? (
              <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                {txLog.map((entry) => (
                  <li key={entry.hash} style={{ marginBottom: 4 }}>
                    <strong>{entry.label}</strong>{" "}
                    <code>{entry.hash}</code>
                    {entry.rpcStatus ? ` — ${entry.rpcStatus}` : ""}{" "}
                    <button type="button" onClick={() => handleCheckTx(entry.hash)}>
                      Check status
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ fontSize: 13 }}>No transactions submitted in this browser yet.</p>
            )}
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
                  {credentialCheck.status === "issuer_suspended" &&
                    "The issuer is suspended, so the contract reports this credential as invalid until the issuer is resumed."}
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
