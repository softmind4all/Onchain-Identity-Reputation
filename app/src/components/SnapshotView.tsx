"use client";

import { CredentialTable } from "./CredentialTable";
import { ReputationPanel } from "./ReputationPanel";
import type { Snapshot } from "@/lib/reads";
import { shortAddress, shortHash } from "@/lib/format";
import { formatTimestamp } from "@/lib/reputation";

const card = {
  border: "1px solid #d6d9e0",
  borderRadius: 12,
  padding: 16,
  marginBottom: 24,
} as const;

function Source({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ color: "#5b6472", fontSize: 12, display: "block" }}>
      Source: {children}
    </span>
  );
}

/**
 * Read-only identity view for any address.
 *
 * Used by the public verification page and the public profile. It never asks
 * for a wallet: every value is a simulation against the deployed contracts.
 */
export function SnapshotView({ snapshot }: { snapshot: Snapshot }) {
  const { profile, token } = snapshot;

  return (
    <div>
      <section style={card}>
        <h2 style={{ marginTop: 0 }}>Identity</h2>
        <p style={{ wordBreak: "break-all", marginTop: 0 }}>
          <strong>{shortAddress(snapshot.address)}</strong>
          <br />
          <code style={{ fontSize: 12 }}>{snapshot.address}</code>
        </p>

        {profile.hasSoulbound ? (
          <>
            <p style={{ marginBottom: 4 }}>
              <span style={{ color: "#027a48", fontWeight: 600 }}>Registered</span>{" "}
              — this address holds a soulbound identity token.
            </p>
            <dl
              style={{
                display: "grid",
                gridTemplateColumns: "auto 1fr",
                gap: "6px 12px",
                fontSize: 13,
                margin: 0,
              }}
            >
              <dt style={{ color: "#5b6472" }}>Metadata URI</dt>
              <dd style={{ margin: 0, wordBreak: "break-all" }}>
                {token?.uri ? <code>{token.uri}</code> : "not readable"}
              </dd>
              <dt style={{ color: "#5b6472" }}>Issued</dt>
              <dd style={{ margin: 0 }}>
                {token ? formatTimestamp(token.issuedAt) : "not readable"}
              </dd>
              <dt style={{ color: "#5b6472" }}>Transferable</dt>
              <dd style={{ margin: 0 }}>No — soulbound tokens are locked</dd>
            </dl>
          </>
        ) : (
          <p>
            <span style={{ color: "#b54708", fontWeight: 600 }}>Not registered</span>{" "}
            — no soulbound identity token exists for this address.
          </p>
        )}
        <Source>soulbound-token and identity-aggregator contracts (state read)</Source>
      </section>

      <section style={card}>
        <h2 style={{ marginTop: 0 }}>Credentials</h2>
        <p style={{ fontSize: 13, color: "#5b6472", marginTop: 0 }}>
          {snapshot.credentialCountOnChain} active credential
          {snapshot.credentialCountOnChain === 1 ? "" : "s"} counted on chain.
          {snapshot.eventsScanned
            ? " Types below come from the on-chain type getter or recent contract events."
            : " No stored types or recent events mentioned this address, so only explicitly checked types appear."}
        </p>
        <CredentialTable credentials={snapshot.credentials} />
        <Source>
          credential-registry contract (state read) plus issue/revoke events for
          discovery
        </Source>
      </section>

      <ReputationPanel
        reputation={snapshot.reputation}
        capabilities={snapshot.capabilities}
      />

      <section style={{ ...card, fontSize: 13, color: "#5b6472" }}>
        <h2 style={{ marginTop: 0, color: "#101828" }}>Verification record</h2>
        <p style={{ margin: "0 0 4px" }}>
          Checked at {new Date(snapshot.checkedAt).toISOString().slice(0, 19).replace("T", " ")} UTC
        </p>
        <p style={{ margin: "0 0 4px", wordBreak: "break-all" }}>
          Network: Stellar Testnet · RPC: <code>{process.env.NEXT_PUBLIC_RPC_URL || "default"}</code>
        </p>
        <p style={{ margin: "0 0 4px" }}>
          Simulation source account: <code>{shortAddress(snapshot.readSource)}</code>{" "}
          (public key, signs nothing)
        </p>
        {snapshot.credentials.some((c) => c.contentHashHex) && (
          <p style={{ margin: 0 }}>
            Content hashes shown are public commitments:{" "}
            <code>
              {shortHash(
                snapshot.credentials.find((c) => c.contentHashHex)?.contentHashHex ?? ""
              )}
            </code>
            . The document and its salt stay off chain.
          </p>
        )}
      </section>
    </div>
  );
}
