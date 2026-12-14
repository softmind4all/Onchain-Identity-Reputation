"use client";

import { useEffect, useState } from "react";
import { formatError } from "@/lib/format";
import {
  MAX_CORRECTION_REASON_BYTES,
  validateCorrection,
  validateDisputeSubject,
} from "@/lib/dispute";

interface DisputePanelProps {
  available: boolean;
  disputed: boolean | null;
  defaultSubject: string;
  disabled?: boolean;
  onChallenge: (subject: string) => Promise<void> | void;
  onResolve: (subject: string, clearSignals: boolean) => Promise<void> | void;
  onResolveWithCorrection: (
    subject: string,
    clearSignals: boolean,
    reason: string,
    evidenceHash: Uint8Array
  ) => Promise<void> | void;
  onError: (label: string, message: string) => void;
}

const card = {
  border: "1px solid #d6d9e0",
  borderRadius: 12,
  padding: 16,
  marginBottom: 24,
} as const;

const inputStyle = {
  display: "block",
  width: "100%",
  padding: 8,
  marginTop: 4,
  marginBottom: 12,
} as const;

export function DisputePanel({
  available,
  disputed,
  defaultSubject,
  disabled = false,
  onChallenge,
  onResolve,
  onResolveWithCorrection,
  onError,
}: DisputePanelProps) {
  const [subject, setSubject] = useState(defaultSubject);
  const [clearSignals, setClearSignals] = useState(false);
  const [reason, setReason] = useState("");
  const [evidenceHashHex, setEvidenceHashHex] = useState("");

  useEffect(() => {
    setSubject(defaultSubject);
  }, [defaultSubject]);

  if (!available) {
    return (
      <section style={card}>
        <h2 style={{ marginTop: 0 }}>Reputation disputes</h2>
        <p style={{ fontSize: 13, color: "#5b6472", marginBottom: 0 }}>
          This deployed reputation contract predates the dispute workflow, so
          challenge and resolution calls are unavailable.
        </p>
      </section>
    );
  }

  async function handleChallenge() {
    let target: string;
    try {
      target = validateDisputeSubject(subject);
    } catch (err) {
      onError("Open reputation dispute", formatError(err));
      return;
    }
    await onChallenge(target);
  }

  async function handleResolve() {
    let target: string;
    try {
      target = validateDisputeSubject(subject);
    } catch (err) {
      onError("Resolve reputation dispute", formatError(err));
      return;
    }
    await onResolve(target, clearSignals);
  }

  async function handleResolveWithCorrection() {
    let target: string;
    let correction: ReturnType<typeof validateCorrection>;
    try {
      target = validateDisputeSubject(subject);
      correction = validateCorrection(reason, evidenceHashHex);
    } catch (err) {
      onError("Resolve dispute with correction", formatError(err));
      return;
    }
    await onResolveWithCorrection(
      target,
      clearSignals,
      correction.reason,
      correction.evidenceHash
    );
  }

  return (
    <section style={card}>
      <h2 style={{ marginTop: 0 }}>Reputation disputes</h2>
      <p style={{ fontSize: 13, color: "#5b6472" }}>
        Any account can open a challenge during the dispute window after a
        recent oracle submission. While a dispute is open, the contract freezes
        the subject&apos;s score to 0 and rejects new oracle submissions; the
        admin resolves it. A challenge is a circuit breaker, not a finding of
        fraud. Resolving requires the reputation contract admin: on Deployment 3
        the admin is the timelock contract, so direct wallet resolutions are
        rejected and must be scheduled through the timelock. On a single-admin
        deployment such as Deployment 4, connect the admin wallet.
      </p>
      <p style={{ fontSize: 13 }}>
        <strong>Status:</strong>{" "}
        {disputed === true
          ? "Open dispute — score frozen until an admin resolves it"
          : disputed === false
            ? "No open dispute"
            : "Unknown (dispute read failed)"}
      </p>

      <label htmlFor="dispute-subject">
        Dispute subject address
        <input
          id="dispute-subject"
          style={inputStyle}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="G..."
        />
      </label>

      <label
        style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}
      >
        <input
          type="checkbox"
          checked={clearSignals}
          onChange={(e) => setClearSignals(e.target.checked)}
        />
        Clear stored oracle signals when resolving (score restarts from 0)
      </label>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={handleChallenge}
          disabled={disabled || disputed === true}
        >
          Open dispute (challenge)
        </button>
        <button
          type="button"
          onClick={handleResolve}
          disabled={disabled || disputed === false}
        >
          Resolve dispute (admin)
        </button>
      </div>

      <div
        style={{
          marginTop: 16,
          borderTop: "1px solid #eaecf0",
          paddingTop: 12,
        }}
      >
        <h3 style={{ marginTop: 0 }}>Resolve with correction (admin)</h3>
        <p style={{ fontSize: 13, color: "#5b6472", marginTop: 0 }}>
          Records a public correction entry containing the prior and new score,
          the clear-signals flag, your reason (at most{" "}
          {MAX_CORRECTION_REASON_BYTES} UTF-8 bytes) and a 32-byte evidence
          hash. Do not put personal data in the reason.
        </p>
        <label htmlFor="dispute-reason">
          Correction reason
          <textarea
            id="dispute-reason"
            style={{ ...inputStyle, minHeight: 64 }}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Signals corrected after evidence review"
          />
        </label>
        <label htmlFor="dispute-evidence-hash">
          Correction evidence hash (64 hex characters)
          <input
            id="dispute-evidence-hash"
            style={inputStyle}
            value={evidenceHashHex}
            onChange={(e) => setEvidenceHashHex(e.target.value)}
            placeholder="SHA-256 of canonical off-chain evidence"
          />
        </label>
        <button
          type="button"
          onClick={handleResolveWithCorrection}
          disabled={disabled || disputed === false}
        >
          Resolve with correction (admin)
        </button>
      </div>
    </section>
  );
}
