"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { SnapshotView } from "@/components/SnapshotView";
import { isValidAddress, loadSnapshot, type Snapshot } from "@/lib/reads";
import { shortAddress } from "@/lib/format";
import { formatError } from "@/lib/format";

export default function ProfilePage() {
  const params = useParams<{ address: string }>();
  const address = decodeURIComponent(params?.address ?? "");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<"address" | "link" | null>(null);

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
      {snapshot && <SnapshotView snapshot={snapshot} />}
    </main>
  );
}
