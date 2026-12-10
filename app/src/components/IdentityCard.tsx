import type { IdentityProfile, Signals } from "@stellar-identity/sdk";

interface Props {
  profile: IdentityProfile;
  signals?: Signals | null;
  disputed?: boolean;
}

/**
 * Displays an aggregated identity profile and optional signal breakdown.
 */
export function IdentityCard({ profile, signals, disputed }: Props) {
  return (
    <section
      style={{
        border: "1px solid #d1d5db",
        borderRadius: 8,
        padding: 20,
        marginTop: 20,
        background: "#f9fafb",
      }}
    >
      <h2 style={{ marginTop: 0 }}>Identity Profile</h2>
      <p>
        <strong>Address:</strong> <code>{profile.subject}</code>
      </p>
      <p>
        <strong>Soulbound Token:</strong>{" "}
        {profile.hasSoulbound ? "✓ Issued" : "✗ Not issued"}
      </p>
      <p>
        <strong>Reputation Score:</strong> {profile.reputationScore} / 1000
        {disputed && (
          <span style={{ color: "#b91c1c", marginLeft: 8, fontWeight: 600 }}>
            (Disputed / Frozen)
          </span>
        )}
      </p>
      <p>
        <strong>Active Credentials:</strong> {profile.credentialCount}
      </p>

      {signals && (
        <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid #e5e7eb" }}>
          <h3 style={{ margin: "0 0 8px 0", fontSize: 15 }}>Signal Breakdown (0–100)</h3>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>Credentials (30%): {signals.credentialCount}</li>
            <li>Transaction Volume (25%): {signals.txVolume}</li>
            <li>Account Age (15%): {signals.accountAgeDays}</li>
            <li>Governance Votes (15%): {signals.governanceVotes}</li>
            <li>DeFi Interactions (15%): {signals.defiInteractions}</li>
          </ul>
        </div>
      )}
    </section>
  );
}
