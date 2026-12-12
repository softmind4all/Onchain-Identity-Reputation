"use client";

import { useState } from "react";
import Link from "next/link";
import { SnapshotView } from "@/components/SnapshotView";
import { isValidAddress, loadSnapshot, type Snapshot } from "@/lib/reads";
import { formatError } from "@/lib/format";

const RPC = process.env.NEXT_PUBLIC_RPC_URL || "https://soroban-testnet.stellar.org";
const SOULBOUND = process.env.NEXT_PUBLIC_SOULBOUND_CONTRACT || "<soulbound contract>";
const CREDENTIALS = process.env.NEXT_PUBLIC_CREDENTIAL_CONTRACT || "<credential contract>";
const REPUTATION = process.env.NEXT_PUBLIC_REPUTATION_CONTRACT || "<reputation contract>";
const AGGREGATOR = process.env.NEXT_PUBLIC_AGGREGATOR_CONTRACT || "<aggregator contract>";

const snippet = `import {
  IdentityAggregatorClient,
  ReputationScoreClient,
  CredentialRegistryClient,
  SoulboundTokenClient,
} from "@stellar-identity/sdk/browser";

const config = {
  rpcUrl: "${RPC}",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount: "G...", // any funded Testnet account, used for simulation only
  contracts: {
    soulboundToken: "${SOULBOUND}",
    credentialRegistry: "${CREDENTIALS}",
    reputationScore: "${REPUTATION}",
    identityAggregator: "${AGGREGATOR}",
  },
};

const aggregator = new IdentityAggregatorClient(config);
const reputation = new ReputationScoreClient(config);
const credentials = new CredentialRegistryClient(config);
const soulbound = new SoulboundTokenClient(config);

const profile = await aggregator.profile(address); // identity + score + count
const score = await reputation.score(address);
const signals = await reputation.signals(address);
const valid = await credentials.verify(address, "KYC"); // false if expired or absent
const credential = await credentials.get(address, "KYC"); // null when absent
const token = await soulbound.get(address); // null when unregistered
`;

export default function VerifyPage() {
  const [input, setInput] = useState("");
  const [types, setTypes] = useState("KYC");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSnapshot(null);

    const match = input.match(/G[A-Z2-7]{55}/);
    const address = match ? match[0] : input.trim();
    if (!isValidAddress(address)) {
      setError("Enter a Stellar public key that starts with G and has 56 characters.");
      return;
    }

    setLoading(true);
    try {
      const result = await loadSnapshot(
        address,
        types.split(",").map((t) => t.trim()).filter(Boolean)
      );
      setSnapshot(result);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px", fontFamily: "sans-serif" }}>
      <h1>Verify a Stellar wallet</h1>
      <p>
        Check any Stellar Testnet address without connecting a wallet. Every
        value is read from the deployed contracts.
      </p>

      <form onSubmit={onSubmit} style={{ marginBottom: 24 }}>
        <label style={{ display: "block", marginBottom: 12 }}>
          Stellar address or profile URL
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="G..."
            required
            style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 8, marginTop: 4 }}
          />
        </label>
        <label style={{ display: "block", marginBottom: 12 }}>
          Credential types to check (comma separated, optional)
          <input
            value={types}
            onChange={(e) => setTypes(e.target.value)}
            placeholder="KYC, DAO"
            style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 8, marginTop: 4 }}
          />
        </label>
        <button type="submit" disabled={loading}>
          {loading ? "Reading contracts…" : "Verify"}
        </button>
      </form>

      {loading && <p>Reading identity, credentials and reputation from Stellar Testnet…</p>}
      {error && (
        <p role="alert" style={{ color: "#b42318" }}>
          {error}
        </p>
      )}

      {snapshot && (
        <>
          <p style={{ fontSize: 13, wordBreak: "break-all" }}>
            Public link:{" "}
            <Link href={`/profile/${snapshot.address}`}>/profile/{snapshot.address}</Link>
          </p>
          <SnapshotView snapshot={snapshot} />
        </>
      )}

      <details style={{ marginTop: 24 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>
          Reproduce this result with the SDK
        </summary>
        <p style={{ fontSize: 13 }}>
          The same reads are available from{" "}
          <code>@stellar-identity/sdk</code> without this website.
        </p>
        <pre
          style={{
            background: "#101828",
            color: "#f9fafb",
            padding: 12,
            borderRadius: 8,
            overflowX: "auto",
            fontSize: 12,
          }}
        >
          {snippet}
        </pre>
      </details>
    </main>
  );
}
