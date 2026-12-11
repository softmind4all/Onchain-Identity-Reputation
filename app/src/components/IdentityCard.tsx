import type { IdentityProfile } from "@stellar-identity/sdk/browser";

interface Props {
  profile: IdentityProfile;
}

/**
 * Displays an aggregated identity profile.
 */
export function IdentityCard({ profile }: Props) {
  return (
    <div
      style={{
        border: "1px solid #d6d9e0",
        borderRadius: 12,
        padding: 16,
      }}
    >
      <h2 style={{ marginTop: 0 }}>Identity Profile</h2>
      <p>
        <strong>Address:</strong> {profile.subject}
      </p>
      <p>
        <strong>Soulbound Token:</strong>{" "}
        {profile.hasSoulbound ? "✓ Issued" : "✗ Not issued"}
      </p>
      <p>
        <strong>Reputation Score:</strong> {profile.reputationScore} /
        1000
      </p>
      <p>
        <strong>Active Credentials:</strong>{" "}
        {profile.credentialCount}
      </p>
    </div>
  );
}
