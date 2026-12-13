"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { SnapshotView } from "@/components/SnapshotView";
import { isValidAddress, loadSnapshot, type Snapshot } from "@/lib/reads";
import { fetchApiReputation, getApiBase, type ApiReputation } from "@/lib/api";
import { shortAddress } from "@/lib/format";
import { formatError } from "@/lib/format";

export default function ProfilePage() {
  const params = useParams<{ address: string }>();
  const address = decodeURIComponent(params?.address ?? "");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<"address" | "link" | null>(null);
  const [apiReputation, setApiReputation] = useState<ApiReputation | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    if (!isValidAddress(address)) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadSnapshot(address)
      .then((result) => {
        if (!cancelled) setSnapshot(result);
      })
      .catch((err) => {
        if (!cancelled) setError(formatError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  // Optional second read path. Nothing happens when no API is configured.
  useEffect(() => {
    if (!isValidAddress(address) || !getApiBase()) return;
    let cancelled = false;
    fetchApiReputation(address)
      .then((result) => {
        if (!cancelled) {
          setApiReputation(result);
          setApiError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setApiReputation(null);
          setApiError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  async function copy(kind: "address" | "link") {
    const text =
      kind === "address" ? address : `${window.location.origin}/profile/${address}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Copy failed. Select the text and copy it manually.");
    }
  }

  if (!isValidAddress(address)) {
    return (
      <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px", fontFamily: "sans-serif" }}>
        <h1>Public profile</h1>
        <p role="alert" style={{ color: "#b42318" }}>
          This URL does not contain a valid Stellar address.
        </p>
        <p>
          <Link href="/verify">Verify a wallet instead</Link>
        </p>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px", fontFamily: "sans-serif" }}>
      <h1 style={{ marginBottom: 4 }}>Public profile</h1>
      <p style={{ marginTop: 0, color: "#5b6472" }}>{shortAddress(address)}</p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
        <button type="button" onClick={() => copy("address")}>
          {copied === "address" ? "Address copied" : "Copy address"}
        </button>
        <button type="button" onClick={() => copy("link")}>
          {copied === "link" ? "Link copied" : "Copy profile link"}
        </button>
        <Link href={`/verify`} style={{ alignSelf: "center", fontSize: 13 }}>
          Verify another wallet
        </Link>
      </div>

      {loading && <p>Reading contracts…</p>}
      {error && (
        <p role="alert" style={{ color: "#b42318" }}>
          {error}
        </p>
      )}
      {apiReputation && snapshot && (
        <section
          style={{
            border: "1px solid #e4e7ec",
            borderRadius: 8,
            padding: 12,
            marginBottom: 24,
            fontSize: 14,
          }}
        >
          <h2 style={{ fontSize: 15, margin: "0 0 8px" }}>Oracle API view</h2>
          <p style={{ margin: "0 0 4px" }}>
            Score {apiReputation.score}, {apiReputation.oracleCount} of{" "}
            {apiReputation.minOracles} oracles, dispute{" "}
            {apiReputation.disputeStatus}.
          </p>
          {apiReputation.score === snapshot.reputation.score ? (
            <p style={{ margin: 0, color: "#067647" }}>
              The API and the direct contract read agree.
            </p>
          ) : (
            <p role="alert" style={{ margin: 0, color: "#b42318" }}>
              The API score ({apiReputation.score}) differs from the direct read
              ({snapshot.reputation.score}). Trust neither until the difference
              is explained.
            </p>
          )}
        </section>
      )}
      {apiError && (
        <p style={{ color: "#5b6472", fontSize: 13 }}>
          Oracle API read failed: {apiError}. The contract read above is
          unaffected.
        </p>
      )}
      {snapshot && <SnapshotView snapshot={snapshot} />}
    </main>
  );
}
