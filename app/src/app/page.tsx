import { DeploymentInfo } from "@/components/DeploymentInfo";
import { IdentityDashboard } from "@/components/IdentityDashboard";

/**
 * Home page — identity dashboard.
 * Connect Freighter, then view the aggregated profile and submit
 * registration/credential transactions.
 */
export default function Home() {
  return (
    <main
      style={{
        fontFamily: "sans-serif",
        maxWidth: 720,
        margin: "60px auto",
        padding: "0 16px",
      }}
    >
      <h1>Stellar Onchain Identity</h1>
      <p>
        Connect your Stellar wallet to view your identity profile,
        credentials, and reputation score. You can also{" "}
        <a href="/verify" style={{ color: "#175cd3" }}>
          verify any wallet without connecting
        </a>
        .
      </p>
      <IdentityDashboard />
      <DeploymentInfo />
    </main>
  );
}
