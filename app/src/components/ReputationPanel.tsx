"use client";

import type { ReputationView } from "@/lib/reads";
import type { Capabilities } from "@/lib/reads";
import { formatAge, formatTimestamp } from "@/lib/reputation";

const card = {
  border: "1px solid #d6d9e0",
  borderRadius: 12,
  padding: 16,
  marginBottom: 24,
} as const;

function Badge({ tone, children }: { tone: "ok" | "warn" | "info"; children: React.ReactNode }) {
  const colors = {
    ok: { background: "#ecfdf3", color: "#027a48" },
    warn: { background: "#fffaeb", color: "#b54708" },
    info: { background: "#eff8ff", color: "#175cd3" },
  } as const;
  return (
    <span
      style={{
        ...colors[tone],
        borderRadius: 999,
        padding: "2px 8px",
        fontSize: 12,
        fontWeight: 600,
      }}
    >
      {children}
    </span>
  );
}

/**
 * Reputation with its arithmetic exposed.
 *
 * Every number is either read from the contract or computed here from those
 * reads. A difference between the two is shown as a warning, not hidden.
 */
export function ReputationPanel({
  reputation,
  capabilities,
}: {
  reputation: ReputationView;
  capabilities: Capabilities;
}) {
  const { signals, explanation } = reputation;

  return (
    <section style={card}>
      <h2 style={{ marginTop: 0 }}>Reputation</h2>

      <p style={{ fontSize: 28, fontWeight: 700, margin: "0 0 4px" }}>
        {reputation.score} <span style={{ fontSize: 16, fontWeight: 400 }}>/ 1000</span>
      </p>
      <p style={{ marginTop: 0, color: "#5b6472", fontSize: 13 }}>
        On-chain score from the reputation contract.
      </p>

      <div style={{ overflowX: "auto", maxWidth: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr style={{ textAlign: "left", color: "#5b6472" }}>
            <th style={{ padding: "6px 0" }}>Signal</th>
            <th>Value</th>
            <th>Weight</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {explanation.factors.map((factor) => (
            <tr key={factor.key} style={{ borderTop: "1px solid #eaecf0" }}>
              <td style={{ padding: "6px 0" }}>{factor.label}</td>
              <td>{factor.value} / 100</td>
              <td>{factor.weight}</td>
              <td>{factor.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <p style={{ fontSize: 13, marginTop: 8 }}>
        <strong>Calculation:</strong> min(1000, floor(sum(signal × weight) / 100)) ={" "}
        <strong>{explanation.computed}</strong>
      </p>
      {explanation.matchesOnChain ? (
        <p style={{ fontSize: 13, color: "#027a48", marginTop: 0 }}>
          The formula above reproduces the on-chain score.
        </p>
      ) : (
        <p role="alert" style={{ fontSize: 13, color: "#b54708", marginTop: 0 }}>
          The formula gives {explanation.computed}, but the contract reports{" "}
          {reputation.score}. The deployed contract may use a different model
          than this build. Treat the on-chain value as authoritative.
        </p>
      )}

      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 13 }}>
        <dt style={{ color: "#5b6472" }}>Last signal update</dt>
        <dd style={{ margin: 0 }}>
          {formatTimestamp(signals.updatedAt)} ({formatAge(reputation.ageSeconds)})
        </dd>
        <dt style={{ color: "#5b6472" }}>Freshness</dt>
        <dd style={{ margin: 0 }}>
          {reputation.stale ? (
            <Badge tone="warn">Stale — older than {Math.round(reputation.maxSignalAgeSeconds / 86400)} days</Badge>
          ) : (
            <Badge tone="ok">Current</Badge>
          )}
        </dd>
        <dt style={{ color: "#5b6472" }}>Oracle submissions</dt>
        <dd style={{ margin: 0 }}>
          {signals.oracleCount} aggregated, {reputation.submissionCount} submitted in total
          {reputation.minOracles > 0 ? `, quorum ${reputation.minOracles}` : ""}
        </dd>
        <dt style={{ color: "#5b6472" }}>Dispute</dt>
        <dd style={{ margin: 0 }}>
          {capabilities.dispute ? (
            reputation.disputed ? (
              <Badge tone="warn">Score frozen by an open dispute</Badge>
            ) : (
              <Badge tone="ok">No open dispute</Badge>
            )
          ) : (
            <Badge tone="info">Not available — deployed contract predates disputes</Badge>
          )}
        </dd>
      </dl>

      <p style={{ fontSize: 12, color: "#5b6472", marginBottom: 0 }}>
        Signal values are submitted by the authorized oracle accounts listed in
        the contract; they are not measured by this website. The score is
        behavioural evidence, not proof of trustworthiness.
      </p>
    </section>
  );
}
