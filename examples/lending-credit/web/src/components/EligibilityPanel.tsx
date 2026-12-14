"use client";

import type { Application } from "@/lib/reads";

function formatTime(seconds: number | null | undefined): string {
  if (!seconds) return "—";
  return new Date(seconds * 1000).toISOString();
}

export function EligibilityPanel({
  application,
  loading,
  error,
  onRefresh,
}: {
  application: Application | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}) {
  if (!application) {
    return (
      <section className="card" aria-labelledby="eligibility-heading">
        <h2 id="eligibility-heading">Lending eligibility</h2>
        {error ? (
          <p role="alert" className="alert">
            {error}
          </p>
        ) : (
          <p className="muted">
            Sign in to read the connected wallet&apos;s on-chain identity,
            credential and reputation state.
          </p>
        )}
      </section>
    );
  }
  const { decision, credentials, reputation, profile } = application;
  return (
    <section className="card" aria-labelledby="eligibility-heading">
      <div className="row-between">
        <div>
          <h2 id="eligibility-heading">Lending eligibility</h2>
          <p className="muted">
            Evaluated {new Date(decision.checkedAt * 1000).toISOString()} against
            the documented default lender policy.
          </p>
        </div>
        <button
          type="button"
          className="secondary"
          onClick={onRefresh}
          disabled={loading}
        >
          {loading ? "Refreshing…" : "Refresh on-chain state"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="alert">
          {error}
        </p>
      ) : null}
      <div
        className={`verdict ${decision.eligible ? "ok" : "no"}`}
        data-testid="eligibility-verdict"
      >
        <strong>
          {decision.eligible
            ? "Access approved under policy"
            : "Access rejected under policy"}
        </strong>
        <span>
          {decision.eligible
            ? "Identity, credential and reputation checks passed."
            : `${decision.checks.filter((check) => !check.ok).length} check(s) failed.`}
        </span>
      </div>

      <h3>Policy checks</h3>
      <table>
        <thead>
          <tr>
            <th>Check</th>
            <th>Result</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {decision.checks.map((check) => (
            <tr key={check.id}>
              <td className="mono">{check.id}</td>
              <td>
                <span className={`pill ${check.ok ? "ok" : "no"}`}>
                  {check.ok ? "pass" : "fail"}
                </span>
              </td>
              <td>{check.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {decision.warnings.map((warning) => (
        <p key={warning} className="warn-box">
          {warning}
        </p>
      ))}

      <h3>Identity &amp; credentials</h3>
      <dl className="grid">
        <div>
          <dt>Soulbound token</dt>
          <dd>{profile.hasSoulbound ? "present" : "absent"}</dd>
        </div>
        <div>
          <dt>On-chain credential count</dt>
          <dd>{profile.credentialCount}</dd>
        </div>
        <div>
          <dt>Aggregator score</dt>
          <dd>{profile.reputationScore}</dd>
        </div>
      </dl>
      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th>Status</th>
            <th>Issuer</th>
            <th>Issued</th>
            <th>Expires</th>
          </tr>
        </thead>
        <tbody>
          {credentials.map((credential) => (
            <tr key={credential.type}>
              <td>{credential.type}</td>
              <td>
                <span
                  className={`pill ${
                    credential.status === "valid" ? "ok" : "no"
                  }`}
                >
                  {credential.status}
                </span>
              </td>
              <td className="mono small">{credential.issuer ?? "—"}</td>
              <td className="small">
                {credential.issuedAt
                  ? formatTime(credential.issuedAt)
                  : "—"}
              </td>
              <td className="small">
                {credential.expiresAt
                  ? formatTime(credential.expiresAt)
                  : "no expiry"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Reputation evidence</h3>
      <dl className="grid">
        <div>
          <dt>Score (0–1000)</dt>
          <dd>{decision.reputation.score}</dd>
        </div>
        <div>
          <dt>Freshness</dt>
          <dd>
            {decision.reputation.signalAgeSeconds === null
              ? "no submission"
              : `${decision.reputation.signalAgeSeconds}s old`}
          </dd>
        </div>
        <div>
          <dt>Oracle quorum</dt>
          <dd>
            {decision.reputation.oracleCount} / minimum{" "}
            {decision.reputation.minOracles}
          </dd>
        </div>
        <div>
          <dt>Dispute</dt>
          <dd>
            {reputation.disputed === null
              ? "unknown"
              : reputation.disputed
                ? "open (frozen)"
                : "none"}
          </dd>
        </div>
        <div>
          <dt>Credential registry binding</dt>
          <dd className="mono small">
            {reputation.credentialRegistry ?? "not bound"}
          </dd>
        </div>
        <div>
          <dt>Last oracle update</dt>
          <dd>{formatTime(Number(reputation.signals.updatedAt))}</dd>
        </div>
      </dl>
      <p className="muted small">
        Score recomputed from signals:{" "}
        {decision.reputation.explanation.computedFromSignals} (published weights
        and formula are shown in the example policy).
      </p>
      {reputation.corrections && reputation.corrections.length > 0 ? (
        <>
          <h3>Dispute corrections</h3>
          <ul>
            {reputation.corrections.map((correction, index) => (
              <li key={`${Number(correction.resolvedAt)}-${index}`}>
                {Number(correction.resolvedAt)}: {correction.priorScore} →{" "}
                {correction.newScore} — {correction.reason}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="muted small">{decision.disclaimer}</p>
    </section>
  );
}
