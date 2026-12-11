# Roadmap

Status date: 2026-12-07. This roadmap separates what is **shipped and tested**
from what is planned and what is **blocked on keys, third parties, or a
redeploy**. A roadmap item is not a claim that it exists.

## Shipped (source, tested)

- Soulbound token, credential registry, reputation score and aggregator.
- Multi-oracle median with configurable quorum and signal-age expiry.
- Salted credential commitments and browser-safe SDK entry point.
- Oracle backend with cursor pagination, constant-time auth, rate limiting,
  idempotency and audit logging.
- Next.js frontend with CSP nonce and network guard.
- Coverage thresholds, secret scanning, dependency review and read-only
  evidence scripts.
- Playwright browser smoke test for the dashboard, CSP nonce and the
  no-extension wallet path, with a fail-fast wallet adapter.
- Deterministic WASM builds with a published hash manifest, enforced in CI.
- Seeded property tests for score bounds and quorum behavior.
- Backend scoring v3: cost-weighted saturating curves, distinctness-based
  governance/DeFi inputs, self-transfer/duplicate/failed-tx exclusion, burst
  penalties, age continuity and an explainable per-request breakdown.
- Backend operability: Prometheus `/metrics` and constant-time API-key rotation
  via `*_PREVIOUS`.
- Frontend salted-commitment generation, with the salt kept off chain.
- Contract gas and backend load baselines (`docs/benchmarks.md`).

## Next (engineering, no external dependency)

1. **Real-extension E2E** for connect, disconnect and signing. The smoke test
   covers the no-extension path; driving Freighter itself needs a browser
   profile with the extension installed.
2. **Deployment comparison**: compare the reproducible source manifest with the
   recorded deployed hashes once an approved redeploy is possible.
3. **Revocation propagation**: document and test the maximum score staleness,
   then ship an event-driven re-submission path in the backend.
4. **Credential schemas** and issuer onboarding documentation.

## Blocked (needs keys, third parties, or a redeploy)

| Item | Why it is blocked |
|---|---|
| 2-of-3 admin + timelock on Testnet | Requires the admin secret and an approved transaction; scripts exist but were not run. |
| Independent oracle operators | Requires third-party operators and operational agreements. |
| Independent security audit | Requires an external auditor. |
| Mainnet | Explicitly out of scope; no Mainnet deployment exists. |
| Redeploy of current source | Contracts on Testnet are older than source; a redeploy changes deployed state and needs approval. |

## Non-goals

- Copying the benchmark's 57-contract breadth or Kubernetes architecture.
- Claiming production readiness before the blockers above are closed.
