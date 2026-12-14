import { DeploymentInfo } from "@/components/DeploymentInfo";
import { IdentityDashboard } from "@/components/IdentityDashboard";

const FEATURES = [
  {
    title: "Soulbound identity",
    body: "One non-transferable token per wallet. The contract admin issues it, so an identity stays tied to the address that holds it.",
  },
  {
    title: "Verifiable credentials",
    body: "Authorized issuers write credentials such as KYC on chain. Anyone can check the status without seeing private documents.",
  },
  {
    title: "Reputation score",
    body: "Oracle signals combine into a 0-1000 score. The panel shows each signal, its weight, and the exact formula.",
  },
];

/**
 * Home page — identity dashboard.
 * Connect Freighter, then view the aggregated profile and submit
 * registration/credential transactions.
 */
export default function Home() {
  return (
    <main className="container">
      <section className="hero">
        <span className="eyebrow">Stellar Testnet</span>
        <h1>Stellar Onchain Identity</h1>
        <p>
          Connect a Stellar wallet to view its identity profile, credentials and
          reputation score. You can also verify any wallet without connecting.
        </p>
        <a className="btn-secondary" href="/verify">
          Open the verifier →
        </a>
      </section>

      <section className="grid" aria-label="What this app provides">
        {FEATURES.map((feature) => (
          <article className="card" key={feature.title}>
            <h3>{feature.title}</h3>
            <p>{feature.body}</p>
          </article>
        ))}
      </section>

      <h2 className="section-title">Dashboard</h2>
      <p className="section-note">
        Connect Freighter on Testnet to read your profile or submit a
        transaction.
      </p>
      <div className="card">
        <IdentityDashboard />
      </div>

      <DeploymentInfo />
    </main>
  );
}
