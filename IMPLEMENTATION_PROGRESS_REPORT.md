# Implementation Progress Report

**Date:** 2026-12-11
**Branch:** `hardening/security-governance-v2`
**Baseline:** `73ec223` (merge of `main` into the hardening branch)
**Scope of this pass:** locally executable improvements only. No deployment,
admin migration, key rotation or third-party action was performed.

---

## 1. Initial findings

The repository was inspected before any change: README, PRODUCTION_READINESS,
OPEN_SOURCE_ACCEPTANCE_REPORT, SECURITY_REVIEW, TESTING, docs/roadmap,
docs/scoring-model, docs/privacy-threat-model, plus the contract, SDK, backend
and frontend sources and their tests.

Findings that shaped the plan:

1. **The largest credible gap was the scoring pipeline.** The documented model
   (docs/scoring-model.md §3) admitted that ~55% of the score (`tx_volume`,
   `governance`, `defi`) could be maxed by cheap self-generated activity, and
   the roadmap/PRODUCTION_READINESS both listed it as unresolved. This is
   fixable entirely in the backend with no redeploy.
2. **Operability gaps were real but bounded.** `/health` existed with no
   metrics, and API keys could not be rotated without dropping clients.
3. **Governance source was better than the docs implied.** All four identity
   contracts in source expose `transfer_admin`, and the timelock controller has
   schedule/cancel/execute/unauthorized tests. The "must be redeployed to hand
   over admin" note refers to *live bytecode*, not this source. No contract
   change was needed for Phase 1.
4. **Privacy was mostly implemented, but not adopted in the UI.** The SDK has a
   salted, domain-separated `oir.v1` commitment with tests; the frontend still
   asked operators for a bare 64-hex SHA-256 and passed it through.
5. **A committed 7.7 MB vendored package** (`sdk/stellar-stellar-sdk-17.5.0.tgz`)
   was unreferenced and was removed in the merge commit.
6. **Test counts in several documents drifted** from the actual suites
   (aggregator 8 vs 9, reputation 25 vs 27, backend 52 vs 65, frontend 25 vs 29).

Environment: Rust 1.100.1 was installed and pinned via `rust-toolchain.toml`, so
contract gates could be run. `cargo-audit` and the Stellar CLI were **not**
available; no Testnet credentials were present.

---

## 2. Improvements implemented

### 2.1 Backend scoring v3 (Phase 3)

**Files:** `backend/src/signals.js`, `backend/src/app.js`,
`backend/tests/signals.test.js`, `backend/tests/app.test.js`.

- Replaced linear caps with the saturating curve `100·x/(x+k)`:
  - `txVolume`: non-self native payments **by XLM value** plus fees paid, `k = 250 XLM`.
  - `credentialCount`: `k = 20`.
  - `governanceVotes`: **distinct** `gov`/`vote` data keys, `k = 10`.
  - `defiInteractions`: **distinct** contract ids / offer venues / pools, `k = 20`.
  - `accountAgeDays`: linear to 730 days, multiplied by `0.4 + 0.6·continuity`
    where `continuity = min(1, distinct active months / 12)`.
- Excluded failed transactions, duplicate transaction hashes and self-transfers
  before scoring.
- Applied `0.7` burst penalty above 50 transactions/hour and `0.8` duplicate
  penalty above a 25% duplicate ratio to the two activity components.
- Added `breakdown` (raw input, unit, formula, score per signal) and
  `diagnostics` (counts dropped, XLM totals, penalties, distinct keys, active
  months) to the scoring result and to `GET`/`POST /signals/:address`.
- The API submits **only the five numeric signals** on chain; the breakdown is
  never signed into a contract argument (asserted by a test).

Impact: repeated writes of one governance key or repeated calls into one
contract now count once; dust volume earns almost nothing; self-dealing earns
nothing. The on-chain weights, clamp and ABI are unchanged, so this is a
backend release, not a redeploy.

### 2.2 Metrics endpoint (Phase 5)

**Files:** `backend/src/metrics.js` (new), `backend/src/app.js`,
`backend/tests/metrics.test.js` (new).

- `GET /metrics` exposes Prometheus text: `backend_http_requests_total`
  (method, route pattern, status), `backend_http_request_duration_ms`
  histogram, and `oracle_submissions_total{result}`.
- Route labels come from Express route patterns; unmatched paths collapse to
  `unmatched`, so arbitrary URLs cannot grow cardinality.
- Label values are escaped (quote, backslash, newline). No addresses, keys,
  bodies or signed XDR are recorded; a test asserts an address never appears.

### 2.3 API-key rotation (Phase 5)

**Files:** `backend/src/app.js`, `backend/tests/app.test.js`.

- `ORACLE_API_KEY_PREVIOUS` / `ADMIN_API_KEY_PREVIOUS` are accepted during a
  rotation window alongside the current value. Both comparisons are
  constant-time and both are always evaluated.
- Tests cover acceptance of the previous key and rejection of a key matching
  neither.

### 2.4 Salted commitments in the frontend (Phase 4)

**Files:** `app/src/lib/commitment.ts` (new), `app/__tests__/commitment.test.ts`
(new), `app/src/components/IdentityDashboard.tsx`, `app/jest.setup.js` (new),
`app/jest.config.js`, `sdk/package.json`.

- The issuance form can now generate a salted, domain-separated commitment from
  the canonical off-chain document, sets it as the content hash, and displays
  the salt with an explicit "store off chain, never submit it" warning.
- Added an SDK `./commitment` subpath so the helper can be used without pulling
  in the contract clients and the Stellar SDK (which is ESM-only in the jsdom
  test environment). Additive, backward compatible.
- jsdom lacks `TextEncoder`/`crypto.subtle`; the test environment now installs
  Node's Web Crypto and text codecs in `app/jest.setup.js`.

### 2.5 Governance review (Phase 1) — no code change required

Verified by `cargo test --workspace` (73 passed):

- timelock `initialize` rejects a short delay and double initialization;
- `execute` before ETA fails, after ETA calls the target as admin, twice fails;
- cancelled and expired operations cannot execute; self-targeting is rejected;
- scheduling requires exact admin authorization; delay changes only affect new
  operations; `transfer_admin` rotates control;
- each identity contract has `transfer_admin` tests (soulbound, credential,
  reputation, aggregator).

The remaining Phase 1 work is **operational**: applying the multisig +
timelock to the live admin. That is explicitly not authorized and was not
attempted. Live bytecode without `transfer_admin` must be redeployed; see
`docs/timelock-controller.md`.

---

## 3. Security issues resolved

| Issue | Resolution |
|---|---|
| Count-based scoring grindable for ~55% of the score | Replaced with cost-weighted saturating inputs and distinctness deduplication |
| Self-transfers / duplicate hashes / failed txs counted | Excluded and reported in diagnostics |
| Repeated `manage_data` writes inflating governance | Only distinct keys count |
| Repeated invocations inflating DeFi | Only distinct contracts/venues/pools count |
| Burst/wash activity | Hourly burst and duplicate-ratio penalties applied |
| Aged-but-dormant accounts reaching full age score | Continuity multiplier (max 40% from age alone) |
| No observability | Prometheus `/metrics` with bounded labels and escaping |
| API key rotation required downtime | `*_PREVIOUS` rotation window, constant-time comparison |
| Bare hash issuance in the UI | Salted commitment generation with off-chain salt guidance |

---

## 4. Outstanding security issues

- **Oracle trust boundary is unchanged.** A malicious authorized oracle can
  submit any `[0,100]` per signal; the median only helps with genuinely
  independent operators. The live quorum is still project-run.
- **Governance signal is still a heuristic** (`manage_data` prefix) and there
  is no canonical source or economic decay.
- **Oracle provenance, dispute window and slashing are not implemented.**
- **Frontend adoption is opt-in.** The registry still accepts a bare 32-byte
  hash; only contract v2 can reject unsalted commitments.
- **Metrics are unauthenticated** (like `/health`). They expose operational
  data, not secrets; restrict at the proxy if needed. No alerting exists.
- **No secret manager.** Rotation still requires a restart to load new env.
- **Idempotency store is in-process**; multi-replica deployments need a shared
  store.
- **`cargo audit` was not run** (`cargo-audit` unavailable here). npm
  `--audit-level=high` passes; moderate dev-only advisories remain.
- **No real-extension browser E2E** (Freighter remains mocked; Playwright covers
  the no-extension path).

---

## 5. Test results

Run from a clean install on this branch:

| Check | Result |
|---|---|
| `cargo fmt --all -- --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | **91 passed, 0 failed** (3 ignored gas benchmarks) |
| SDK `npm run lint` / `npm run build` | pass |
| SDK `npm test` | **33 passed, 1 skipped** (gated Testnet E2E) |
| Backend `npm run test:coverage` | **80 passed, 0 failed** (10 suites; thresholds pass) |
| App `npm run test:coverage` | **31 passed, 0 failed** (6 suites; thresholds pass) |
| App `npm run build` (Next.js 16.5.0) | pass |
| `npm audit --audit-level=high` (sdk/backend/app) | pass (moderate dev-only advisories remain) |
| `cargo audit` | **not run** — `cargo-audit` not installed in this environment |
| Playwright E2E | **not run** — no browser installed in this environment |
| WASM reproducibility check | **not run** — requires `stellar` CLI 30.x |

Regression coverage added: 13 scoring tests (including a 200-case randomized
invariant test), 4 metrics tests, 2 key-rotation tests, 6 commitment-helper
tests, and an assertion that only five numeric signals are submitted.

### Post-report increments (2026-12-11)

After the phased pass, three follow-up increments landed on the same branch
without changing the five on-chain signal weights:

- **Reputation contract ABI v3:** admin-attested oracle provenance plus a
dispute window and challenge/resolve circuit breaker (14 tests added with the
ABI, 4 adversarial tests later; 91 total).
- **Backend alert hooks:** de-duplicated JSON webhook (`ALERT_WEBHOOK_URL`) for
submission failures, missing API-key configuration and pipeline errors.
- **Shared idempotency store:** `IDEMPOTENCY_STORE=redis` with an atomic
`SET NX PX` reservation so retries on different replicas cannot double-submit
(10 suites, 80 backend tests).

These reduce items 6 and 8 below from "missing" to "implemented, needs
operational rollout": no challenge was filed on Testnet and no alert receiver
or Redis deployment has been exercised in production.

---

## 6. Testnet deployment status

Unchanged. No deployment, migration, admin transfer or key rotation was
performed; none was authorized. The live deployment remains the one recorded in
`TESTNET_DEPLOYMENT_EVIDENCE.md`, whose bytecode predates the current source.
Frontend/backend changes take effect without redeploying contracts; the scoring
change is oracle-side.

---

## 7. Documentation changes

- `README.md`: scoring model rewritten for v3, `/metrics` and key-rotation
  documented, test counts corrected.
- `PRODUCTION_READINESS.md`: scorecard, P0 #5, P1 operability, checklist and
  go/no-go items updated to distinguish implemented vs still open.
- `OPEN_SOURCE_ACCEPTANCE_REPORT.md`: A-03 status, verification counts and
  remaining-blocker wording updated.
- `SECURITY_REVIEW.md`: backend addendum for metrics, rotation and scoring v3.
- `TESTING.md`: suite counts, per-crate counts and new suite descriptions.
- `docs/scoring-model.md`: new §8 documenting v3, its formulas, controls and
  residual limits; §3 relabelled as the historical model.
- `docs/roadmap.md`: shipped items added.
- `CHANGELOG.md`: Unreleased entries for all of the above.

No status claim was upgraded to "production-ready"; the Go/No-Go list still
shows the score item and backend operability item as partial.

---

## 8. External dependencies and blockers

| Blocker | Effect |
|---|---|
| No admin/oracle secrets; no deployment authorization | Live admin migration, timelock handover, redeploy and Testnet E2E cannot be performed |
| No independent oracle operators | Quorum remains a single-operator median |
| No independent auditor | Production go/no-go cannot close |
| `stellar` CLI absent | WASM reproducibility and contract deploys not verified here |
| `cargo-audit` absent | Rust advisory gate not run here (CI runs it) |
| No browser/extension | Real Freighter E2E not run here |

---

## 9. Remaining production-readiness requirements

1. Independent security audit.
2. Apply 2-of-3 multisig + timelock to the live admin; redeploy contracts whose
   live bytecode lacks `transfer_admin`.
3. At least three independently operated oracles with published provenance.
4. Canonical governance data source and economic decay for the score; on-chain
   enforcement of value-weighted inputs cannot exist without an oracle redesign.
5. Contract v2 that enforces or attests salted commitments; adopt it in all
   issuer tooling.
6. Oracle slashing and a governance policy for disputes. The dispute window
   and challenge process are implemented in v3; slashing is not.
7. Upgrade/migration and rollback procedure, longer TTL with a tested keeper.
8. Wire `/metrics` and the alert webhook into an on-call receiver; secret
   manager; operate the shared Redis rate-limit and idempotency stores.
9. Real-extension browser E2E and a soak/load test against agreed budgets.
10. Full Testnet rehearsal of the final artifacts.

**Verdict:** the project remains a Testnet prototype. This pass closes real
gaming and operability gaps and makes the score explainable, but none of the
architectural blockers (independent audit, governance application, independent
oracles) can be closed by code alone.
