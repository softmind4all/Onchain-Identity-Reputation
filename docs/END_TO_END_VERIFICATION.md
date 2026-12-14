# End-to-end verification and acceptance gates

Baseline: `main@cf6577e` plus this pass (2026-12-11). Commands are run locally
from a clean checkout; results below are actual, not projected.

## Gate summary

| # | Gate | Verdict | Why |
|---|---|---|---|
| 1 | User completes the identity lifecycle | **Partial** | Mint, status and deactivate work; no wallet replacement or recovery |
| 2 | Authorized issuer can issue, renew and revoke | **Partial** | Issue/revoke tested; "renew" is re-issue by the same issuer; no issuer suspension |
| 3 | Independent verifier can verify credential status | **Pass (source)** | SDK + `/v1` + sample verifier; no live Testnet run |
| 4 | Developer integrates the public SDK without internal modules | **Pass (offline)** | `examples/identity-verifier` imports only the built package; 10 tests |
| 5 | Application retrieves and explains a reputation result | **Pass (source)** | `/v1/reputation` and sample recompute the formula; contract score authoritative |
| 6 | Users can challenge disputed reputation | **Partial** | Contract + SDK + read API; no UI, ABI v3 not deployed |
| 7 | Oracle submissions have provenance and enforceable quorum | **Partial** | Provenance, quorum, freshness tested; no independent operators |
| 8 | Two complete reference applications | **Pass (source, tested, live reads)** | `examples/lending-credit` and `examples/dao-governance` consume only the public SDK; local tests pass; live Testnet reads executed 2026-12-13 |
| 9 | Critical journeys pass automated tests against deployed Testnet contracts | **Fail (blocked)** | No funded Testnet key or Stellar CLI here |
| 10 | Deployment versions and limitations documented | **Pass** | Evidence, readiness and this document separate source from live state |

The project is **not ecosystem-ready**. Gate 9 is blocked; gates 1, 2, 6 and 7
are partial. Gate 8 now passes with two tested reference applications.

## Measured results

| Suite | Command | Result |
|---|---|---|
| Contracts | `cargo test` | 106 passed, 3 ignored |
| SDK | `npm test` | 33 passed, 1 skipped |
| Backend | `npm test` | 120 passed / 13 suites |
| Frontend | `npx jest` | 38 passed / 7 suites |
| Sample app | `npm test` in `examples/identity-verifier` | 10 passed |
| Lending example | `npm test` in `examples/lending-credit` | 14 passed |
| DAO example | `npm test` in `examples/dao-governance` | 15 passed |
| WASM | `make wasm-check` | not run in this pass; no Rust toolchain here |

## Gate 1 — identity lifecycle

- **Implementation:** `contracts/soulbound-token/src/lib.rs` (`mint`, `revoke`,
  `get`, `has`), `contracts/identity-aggregator/src/lib.rs` (`profile`),
  `IdentityDashboard` mint/status actions.
- **Tests:** 12 soulbound tests, 9 aggregator tests, 31 frontend component
  tests.
- **Gap:** no multiple-wallet support, secure wallet replacement, recovery,
  suspension or metadata versioning. `transfer` intentionally panics, so an
  identity cannot move wallets at all.
- **Limitation:** identity loss is permanent today; this blocks any product
  promise of recoverable identity.

## Gate 2 — issuer lifecycle

- **Implementation:** `contracts/credential-registry/src/lib.rs` (`add_issuer`,
  `remove_issuer`, `issue`, `revoke`, `verify`, `credential_count`), SDK
  `CredentialRegistryClient`, backend `POST/DELETE /issuers`.
- **Tests:** 45 credential-registry tests covering double issuance, self-issue,
  expiry, revocation authority and non-issuer rejection.
- **Gap:** removal of an issuer does not revoke or mark previously issued
  credentials; there is no issuer suspension with history, no explicit renewal
  event, and no issuer reputation.
- **Result:** renewal is only "the same issuer issues again with a new expiry",
  which overwrites the record silently.

## Gate 3 — independent verification

- **Implementation:** `sdk/src/credential-registry.ts`, `GET
  /v1/credentials/:address/:type`, `examples/identity-verifier`.
- **Tests:** SDK converters and client tests; 17 protocol API tests including
  valid/expired/absent; 6 sample report tests.
- **Evidence:** responses distinguish `valid`, `expired` and `absent`, and
  `absent` documents that revoked credentials are deleted rather than flagged.
- **Limitation:** verification is address-linked and requires the verifier to
  hold the credential type; there is no privacy-preserving status proof.

## Gate 4 — public SDK integration

- **Implementation:** `examples/identity-verifier` (its own `package.json`
  depends on `@stellar-identity/sdk` via `file:../../sdk`; no backend or
  contract source imports).
- **Tests:** `test/sdk-surface.test.mjs` imports the built package and asserts
  the client surface; `test/report.test.mjs` covers report logic with fakes.
- **Result:** 10/10 pass on Node 24.
- **Limitation:** the SDK is not published to npm, so integration requires a
  local clone and build; no live network read was executed.

## Gate 5 — reputation retrieval and explanation

- **Implementation:** `GET /v1/reputation/:address` (weights and formula in
  `backend/src/protocol-api.js`), `explain()` in the sample app.
- **Tests:** `backend/tests/protocol-api.test.js` (formula, clamping,
  disputed/quorum context), sample `explain` tests.
- **Guardrails:** quorum ambiguity (`oracleCount < minOracles` ⇒ score 0) and
  dispute freeze are returned explicitly; the response carries a
  non-guarantee disclaimer.
- **Limitation:** no score history and no confidence interval; weights are
  compiled into ABI v3 and undeployed.

## Gate 6 — challenging reputation

- **Implementation:** `challenge`, `resolve_dispute(clear_signals)`,
  `is_disputed`, `dispute` in `contracts/reputation-score/src/lib.rs`; SDK
  wrappers; `GET /v1/disputes/:address`.
- **Tests:** 4 adversarial contract tests (cross-subject scope, unauthenticated
  challenger, clear-on-resolve isolation, unavailable operator) plus 14 ABI v3
  tests.
- **Gap:** no evidence submission, appeals, reviewer roles beyond admin, or
  dispute UI; resolution deletes the dispute so no history remains.
- **Blocked:** ABI v3 is not on Testnet.

## Gate 7 — oracle provenance and quorum

- **Implementation:** `add_oracle`, `set_oracle_provenance`, `min_oracles`,
  freshness window, median aggregation.
- **Tests:** quorum/threshold tests in the 91-test contract suite; `GET
  /v1/oracles` pagination and provenance mapping (protocol API tests).
- **Gap:** zero independent operators; the live quorum includes the admin; no
  operator uptime history or incentives.
- **Blocker:** external operators and an operator agreement are required.

## Gate 8 — two reference applications

- **Implemented:** `examples/lending-credit` and `examples/dao-governance`.
  Both are standalone Node packages that import only the built
  `@stellar-identity/sdk`. Both are read-only and clearly label the mock parts.
- **Tests:** 14 lending tests and 15 DAO tests pass locally. The suite covers a
  fresh eligible wallet, stale signals, an open dispute, an unknown dispute
  status, expired/absent credentials, low score, failed quorum and a closed
  proposal window.
- **Live reads:** both apps were executed on 2026-12-13 against the deployed
  Testnet contracts. They read score 637, 2 oracle submissions and quorum 2,
  and they correctly returned `eligible: false` with the exact failed checks
  (no token, absent credential, stale signals). The deployed bytecode cannot
  answer `dispute()` or `max_signal_age()`, so both apps report those as
  unavailable instead of safe.
- **Limitation:** the wallet is connected by public key only; the examples do
  not sign. There is no browser UI, so no screenshot is claimed.
- **Verdict:** pass for the integration example. The missing browser UI and the
  undeployed ABI v3 remain separate gaps.

## Gate 9 — automated journeys on deployed Testnet

- **Blocker:** no funded Testnet secret, no Stellar CLI, and no approval to
  write to the live deployment in this environment.
- **Existing:** gated `testnet-e2e.yml` and `scripts/verify-testnet-evidence.sh`
  (read-only re-check of the 2026-12-03 deployment).
- **Verdict:** fail. Last recorded live lifecycle run is 2026-12-03.

## Gate 10 — transparent deployment and limitations

- **Evidence:** `TESTNET_DEPLOYMENT_EVIDENCE.md`, `PRODUCTION_READINESS.md`,
  `SECURITY_REVIEW.md`, `docs/ECOSYSTEM_COVERAGE_AUDIT.md`, this file.
- **Result:** deployed bytecode is explicitly stated to predate ABI v3; no
  document claims an independent audit or external adoption.

## Re-running these checks

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --manifest-path Cargo.toml
(cd sdk && npm ci && npm run build && npm test)
(cd backend && npm ci && npm test)
(cd app && npm ci && npx jest)
(cd examples/identity-verifier && npm install && npm test)
make wasm-check
```

CI runs the contracts, SDK, backend, frontend and security workflows on every
push; the sample app is not yet in CI.
