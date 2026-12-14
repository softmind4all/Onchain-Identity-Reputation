"use client";

import type { CredentialView } from "@/lib/reads";
import { shortAddress, shortHash } from "@/lib/format";
import { formatTimestamp } from "@/lib/reputation";

const STATUS_STYLE = {
  valid: { background: "#ecfdf3", color: "#027a48" },
  expired: { background: "#fffaeb", color: "#b54708" },
  issuer_suspended: { background: "#fef3f2", color: "#b42318" },
  absent: { background: "#f2f4f7", color: "#475467" },
} as const;

const STATUS_HELP = {
  valid: "Exists on chain and has not expired.",
  expired: "Exists on chain but its expiry time has passed, so verify() returns false.",
  issuer_suspended:
    "The issuer is suspended, so the contract verify() returns false until it is resumed.",
  absent: "No live credential of this type. It was never issued, or it was revoked.",
} as const;

/**
 * Public credential facts only: type, issuer, timestamps and the content hash.
 * The off-chain document and its salt are never part of this view.
 */
export function CredentialTable({ credentials }: { credentials: CredentialView[] }) {
  if (credentials.length === 0) {
    return (
      <p style={{ fontSize: 14, color: "#5b6472" }}>
        No credentials found. On-chain discovery scans recent contract events
        only; check a known credential type below to confirm the current state.
      </p>
    );
  }

  return (
    <div style={{ overflowX: "auto", maxWidth: "100%" }}>
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr style={{ textAlign: "left", color: "#5b6472" }}>
          <th style={{ padding: "6px 4px" }}>Type</th>
          <th>Status</th>
          <th>Issuer</th>
          <th>Issued</th>
          <th>Expires</th>
        </tr>
      </thead>
      <tbody>
        {credentials.map((credential) => (
          <tr key={credential.credentialType} style={{ borderTop: "1px solid #eaecf0" }}>
            <td style={{ padding: "8px 4px", fontWeight: 600 }}>
              {credential.credentialType}
              {credential.contentHashHex && (
                <div
                  title={`Content hash ${credential.contentHashHex}`}
                  style={{ fontWeight: 400, color: "#5b6472", fontSize: 11 }}
                >
                  hash {shortHash(credential.contentHashHex)}
                </div>
              )}
            </td>
            <td>
              <span
                title={STATUS_HELP[credential.status]}
                style={{
                  ...STATUS_STYLE[credential.status],
                  borderRadius: 999,
                  padding: "2px 8px",
                  fontWeight: 600,
                }}
              >
                {credential.status}
              </span>
            </td>
            <td title={credential.issuer}>
              {credential.issuer ? shortAddress(credential.issuer) : "—"}
            </td>
            <td>{credential.issuedAt ? formatTimestamp(credential.issuedAt) : "—"}</td>
            <td>
              {credential.expiresAt
                ? formatTimestamp(credential.expiresAt)
                : "never"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}
