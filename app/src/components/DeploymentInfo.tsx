"use client";

import { getNetworkConfig, getSdkConfig } from "@/lib/config";
import { formatError } from "@/lib/format";

/**
 * Public deployment facts: which network this build targets, the RPC endpoint
 * it talks to, and the contract addresses it reads. Every address links to the
 * matching Stellar Testnet explorer record so a visitor can check it.
 *
 * Rendered on the landing page so a visitor never has to read the source to
 * know what they are looking at. No secret is involved: only public IDs.
 */
const CONTRACT_LABELS = [
  ["soulboundToken", "Soulbound identity token"],
  ["credentialRegistry", "Credential registry"],
  ["reputationScore", "Reputation score"],
  ["identityAggregator", "Identity aggregator"],
] as const;

export function DeploymentInfo() {
  let network: ReturnType<typeof getNetworkConfig> | null = null;
  let contracts: Record<string, string> = {};
  let error: string | null = null;

  try {
    network = getNetworkConfig();
    contracts = getSdkConfig().contracts;
  } catch (err) {
    error = formatError(err);
  }

  if (!network) {
    return (
      <p role="alert" style={{ color: "#b42318", fontSize: 13 }}>
        Deployment information unavailable: {error}
      </p>
    );
  }

  const explorerBase =
    network.name === "testnet"
      ? "https://stellar.expert/explorer/testnet/contract"
      : "https://stellar.expert/explorer/public/contract";

  return (
    <footer
      style={{
        marginTop: 40,
        paddingTop: 16,
        borderTop: "1px solid #d6d9e0",
        fontSize: 13,
        color: "#475467",
      }}
    >
      <p style={{ marginTop: 0 }}>
        <strong>Stellar {network.label}</strong> — experimental deployment.
        Reputation signals come from authorized Testnet oracle accounts, not
        from production identity providers. Use Testnet funds only.
      </p>
      <p>
        Soroban RPC: <code>{network.rpcUrl}</code>
      </p>
      <p>
        Contracts:{" "}
        <a
          href={explorerBase}
          target="_blank"
          rel="noreferrer"
          style={{ color: "#175cd3" }}
        >
          explorer
        </a>
      </p>
      <ul style={{ paddingLeft: 18, margin: 0 }}>
        {CONTRACT_LABELS.map(([key, label]) => {
          const id = contracts[key] ?? "";
          return (
            <li key={key} style={{ marginBottom: 4 }}>
              {label}:{" "}
              {id ? (
                <a
                  href={`${explorerBase}/${id}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "#175cd3", wordBreak: "break-all" }}
                >
                  <code>{id}</code>
                </a>
              ) : (
                <em>not configured in this build</em>
              )}
            </li>
          );
        })}
      </ul>
    </footer>
  );
}
