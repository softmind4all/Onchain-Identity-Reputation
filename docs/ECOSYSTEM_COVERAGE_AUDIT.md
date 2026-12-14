# Ecosystem Coverage Audit

**Baseline:** `main@cf6577e` (2026-12-11)
**Scope:** master development program, Parts 1–17
**Method:** source inspection, local test execution, read-only checks of
published Testnet evidence. No live writes were performed.

This document is the single tracking artifact for the program. Status values
are deliberately narrow:

| Status | Meaning |
|---|---|
| **Working** | Implemented in source, covered by tests, verified locally |
| **Source only** | Implemented and tested, but the deployed bytecode or hosted service predates it |
| **Partial** | A usable subset exists; the listed gap is real |
| **Documented only** | A runbook or design exists; no code |
| **Not started** | No implementation |
| **Blocked** | Requires keys, funding, external people or approval |

"Tested" never means "audited". No independent security review has occurred.

---

## 1. Repository inventory

### 1.1 Components

| Component | Location | Size | Role |
|---|---|---|---|
| Soulbound token | `contracts/soulbound-token` | 300 lines | Non-transferable identity token |
| Credential registry | `contracts/credential-registry` | 561 lines | Issuer allowlist, credential issue/revoke/verify |
| Reputation score | `contracts/reputation-score` | 1497 lines | Oracle quorum, median aggregation, disputes, provenance |
| Identity aggregator | `contracts/identity-aggregator` | 517 lines | Read-only profile composition |
| Timelock controller | `contracts/timelock-controller` | 589 lines | Delayed privileged operations |
| SDK | `sdk/` | 10 modules + 6 test suites | Typed Soroban clients, signing, commitments, browser entry |
| Backend | `backend/` | 12 modules + 11 suites | Oracle pipeline, REST API, metrics, rate limits, alerting |
| Frontend | `app/` | 1 page + 4 components | Freighter wallet dashboard |
| Operations | `scripts/`, `.github/workflows` | 8 scripts, 5 workflows | Build, deploy, evidence, admin posture, CI |

### 1.2 Test baseline (measured locally on `cf6577e`)

> **Historical baseline.** Current counts (2026-12-14) are contracts 106 passed
> (3 ignored), SDK 39 passed (+1 skipped), backend 122 passed, frontend 38
> passed, identity-verifier 10, lending-credit 14 and dao-governance 15. See
> [`FINAL_ACCEPTANCE_REPORT.md`](../FINAL_ACCEPTANCE_REPORT.md).

| Layer | Command | Result |
|---|---|---|
| Contracts | `cargo test` | 91 passed, 3 ignored (gas benchmarks) |
| SDK | `npm run build && npm run lint && npm test` | 33 passed, 1 skipped (Testnet E2E) |
| Backend | `npm test` | 97 passed / 11 suites |
| Frontend | `npx jest` | 31 passed / 6 suites |
| Static | `cargo fmt --check`, `clippy -D warnings` | pass |
| WASM | `make wasm-check` | manifest matches source |

### 1.3 Feature classification

**Working and tested:** soulbound mint/revoke (non-transferable), issuer
allowlist, credential issue/verify/revoke with expiry, credential count, oracle
allowlist and quorum median, signal freshness window, score clamping,
provenance records, dispute open/resolve, admin transfer, timelock
schedule/cancel/execute, SF Symbol-separated event publication, salted
commitment helper, Freighter connect/sign, API-key rotation, rate limiting
(memory + Redis), idempotency (memory + Redis), audit log, metrics, alert
webhooks, TTL keeper.

**Implemented, tested, not deployed:** reputation ABI v3 (provenance, dispute
window, challenge/resolve), 4 adversarial dispute tests, TTL keeper (never run
against a live network).

**Deployed but differs from source:** Testnet bytecode predates ABI v3; see
`TESTNET_DEPLOYMENT_EVIDENCE.md`. Deployed admin is a single key and the quorum
still includes it.

**Documented but not implemented:** automated TTL scheduling, incident paging,
issuer suspension, credential renewal, credential schemas, ZK proofs,
reputation history, event indexer, reference applications B and C.

**Not started:** identity wallet rotation/recovery, W3C VC mapping, verifier
challenge/receipt flow, developer sandbox, API v1 public surface (this pass adds
read endpoints; see §3).

---

## 2. Requirement matrix

### Part 2 — Identity management

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 2.1 | Identity registration | Partial | `soulbound-token.mint` (admin-only); no self-registration |
| 2.2 | Ownership verification | Working | `soulbound-token.get/has` + wallet signature |
| 2.3 | Wallet-to-identity association | Partial | One token per address; no link table |
| 2.4 | Multiple authorized wallets | Not started | Contract keys token by owner only |
| 2.5 | Secure wallet replacement | Not started | `transfer` deliberately panics |
| 2.6 | Identity recovery | Not started | No guardian/multisig recovery |
| 2.7 | Deactivation | Partial | `revoke` removes the token; no status tombstone |
| 2.8 | Suspension | Not started | No suspended state distinct from minted |
| 2.9 | Status verification | Working | `has`, `get`, aggregator `profile` |
| 2.10 | Identity event history | Partial | Events published, no indexer |
| 2.11 | Metadata versioning | Not started | `uri` is opaque and unversioned |
| 2.12 | Secure migration | Partial | Admin transfer + timelock only |

### Part 3 — Verifiable credentials

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 3.1–3.2 | Issuer registration/authorization | Working | `add_issuer`, `is_issuer`; admin-gated |
| 3.3 | Issuer suspension | Not started | Only add/remove; removal is retroactive to issuance |
| 3.4 | Credential issuance | Working | `issue` with 32-byte commitment |
| 3.5 | Credential acceptance | Not started | Subject cannot reject an issued credential |
| 3.6 | Credential verification | Working | `verify` honours expiry |
| 3.7 | Expiration | Working | `expires_at`, enforced in `verify`/`credential_count` |
| 3.8 | Renewal | Partial | Re-issue by same issuer; no renewal event or history |
| 3.9 | Revocation | Working | `revoke` deletes entry, emits event |
| 3.10 | Status checking | Working | `has`/`verify`/`get`; SDK maps panics to `null` |
| 3.11 | Credential schemas | Not started | `credential_type` is a free string |
| 3.12 | Credential versioning | Not started | No schema/version field |
| 3.13 | Issuer history/provenance | Partial | Events only; reputation contract has oracle provenance, not issuer |
| 3.14 | Verification receipts | Not started | `verify` writes nothing |
| 3.15 | Issuer reputation | Not started | No issuer scoring or accountability |
| — | W3C VC compatibility | Not assessed | Do not claim compliance |

### Part 4 — Privacy and proofs

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 4.1 | Salted commitments | Working | `sdk/src/commitment.ts`, domain `oir.v1`, 15 tests |
| 4.2 | Domain separation | Working | Same module; length-unambiguous preimage |
| 4.3 | Selective disclosure | Not started | No attribute-level proofs |
| 4.4 | Possession proofs | Not started | Signature proves key control only |
| 4.5 | Attribute verification | Not started | No attribute commitments |
| 4.6 | ZK verification | Not started | Requires a circuit + verifier; out of scope for this pass |
| 4.7 | Revocation checks minimizing disclosure | Not started | Status checks are address-linked |
| 4.8–4.10 | Replay protection, expiry, verifier challenges | Not started | No proof envelope exists |
| — | Contract enforcement of salted commitments | Not started | Contract accepts any 32 bytes (audit A-08) |

### Part 5 — Reputation

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 5.1 | Credential signal | Working | `signals.credential_count` from registry |
| 5.2 | Account-age signal | Working | Horizon first-transaction time |
| 5.3 | Transaction activity | Working | Cost-weighted, self-transfer/failed excluded |
| 5.4 | DeFi activity | Working | Operation-type heuristic |
| 5.5 | Governance participation | Partial | `manage_data` heuristic, not a canonical source |
| 5.6 | Verified contributions | Not started | No contribution record type |
| 5.7 | Professional credentials | Partial | Any string type; no schema |
| 5.8 | Community participation | Not started | No signal |
| 5.9 | Historical reliability | Not started | No score history |
| 5.10 | Negative/disputed events | Working | Disputes zero the score until resolved |
| 5.11 | Time decay | Not started | Freshness window only |
| 5.12 | Sybil resistance | Partial | Cost weighting + quorum; no identity uniqueness |
| 5.13 | Collusion detection | Not started | Quorum median only |
| 5.14 | Confidence | Partial | `oracle_count` exposed; no interval |
| 5.15 | Explainability | Partial | Weights published in docs; no API breakdown |
| 5.16 | Score versioning | Working | `version()` returns 3 |
| 5.17 | Historical records | Not started | Latest aggregate only |
| — | Separation of identity / behaviour / eligibility | Partial | Contracts separate; no eligibility layer |

### Part 6 — Oracle network

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 6.1–6.4 | Registration, provenance, authorization, suspension | Working | `add_oracle`, `set_oracle_provenance`, `remove_oracle` |
| 6.5 | Rotation | Partial | Add/remove; no staged rotation procedure in code |
| 6.6 | Quorum configuration | Working | `set_min_oracles`, admin-gated |
| 6.7–6.10 | Validation, dedupe, timestamps, freshness | Working | Fresh-window aggregate, per-oracle overwrite |
| 6.11 | Performance monitoring | Partial | `submission_count`; no uptime/latency tracking |
| 6.12 | Dispute integration | Working | `challenge` freezes; `resolve_dispute` clears |
| 6.13–6.14 | Failure recovery, audit history | Partial | Runbook exists; no on-chain operator history |
| — | Independent operators | Blocked | Requires external operators; none recruited |
| — | Slashing/incentives | Not started | Deliberately deferred without economic model |

### Part 7 — Disputes

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 7.1 | Credential disputes | Not started | Only reputation disputes exist |
| 7.2 | Reputation disputes | Working | `challenge` / `resolve_dispute`, 4 adversarial tests |
| 7.3 | Oracle submission disputes | Partial | Subject-level freeze, not per-submission |
| 7.4 | Issuer misconduct reports | Not started | No reporting channel |
| 7.5 | Evidence submission | Not started | No evidence hash field |
| 7.6 | Deadlines | Partial | `dispute_window` config exists; no auto-resolve deadline |
| 7.7 | Authorized reviewers | Working | Admin-only resolve |
| 7.8–7.10 | Resolution records, appeals, history | Partial | Resolution is destructive; no appeal or history |
| — | Admin cannot silently rewrite history | Partial | No history exists to rewrite; no append-only log |

### Part 8 — Governance

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 8.1 | Multisig administration | Source only | Scripts + docs; live admin is a single key |
| 8.2 | Timelock controller | Working | 14 tests; not deployed |
| 8.3 | Role separation | Partial | Admin vs oracle separated; issuer admin shares admin key |
| 8.4 | Upgrade controls | Working | `update_contract` admin-gated; no timelock on live contracts |
| 8.5 | Emergency pause | Not started | No pause switch |
| 8.6 | Transparent governance events | Partial | Contract events; no indexer |
| 8.7 | Migration procedures | Documented only | Scripts not executed |
| 8.8 | Key rotation | Working | Backend `*_PREVIOUS`; contract admin transfer |
| — | Live WASM vs source | Known gap | Deployed bytecode predates v3 |

### Part 9 — Developer platform

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 9.1 | SDK identity/credential/reputation/dispute surface | Working | Typed clients; 33 tests |
| 9.2 | Selective-disclosure SDK | Not started | Depends on Part 4 |
| 9.3 | Reputation explanation/history | Partial | `signals` + `oracle_count`; no history |
| 9.4 | Event subscriptions | Not started | No indexer or streaming API |
| 9.5a | Pagination | Working | `/v1/oracles?limit&offset` bounded to 1–500 |
| 9.5 | API: profiles, credentials, issuers, reputation, oracles, disputes | Working (reads) | `/v1` in `backend/src/protocol-api.js`; 17 tests; writes remain on legacy routes |
| 9.6 | Auth, rate limit, idempotency, validation, audit, metrics | Working | API key + Redis stores + audit + Prometheus |
| 9.7 | Pagination | Working | `/v1/oracles` with validated limit/offset |
| 9.8 | API versioning | Working this pass | `/v1` prefix; legacy routes retained |
| 9.9 | Developer docs/quick start/examples | Working | `docs/DEVELOPER_INTEGRATION_GUIDE.md`, `docs/api.md`, and three examples: identity-verifier, lending-credit, dao-governance |

### Part 10 — Reference applications

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| A | Identity/credential portal | Partial | Dashboard supports connect, mint, issue, verify, revoke, view score |
| A | Selective disclosure UI | Not started | No proof system |
| A | Dispute UI | Not started | Contract-only |
| A | Issuer management UI | Not started | Backend API only |
| B | Reputation lending demo | Working (read-only, CLI) | `examples/lending-credit`; 14 tests; live Testnet reads 2026-12-13; no browser UI |
| C | DAO contributor demo | Working (read-only, CLI) | `examples/dao-governance`; 15 tests; live Testnet reads 2026-12-13; proposal is clearly a mock |

### Part 11 — Operations

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 11.1 | Soroban event indexer | Not started | No indexer service |
| 11.2 | Horizon ingestion | Working | `horizon.js` with pagination/retry |
| 11.3 | RPC reliability/retry | Partial | SDK polls; no backoff on reads |
| 11.4–11.6 | Idempotency, Redis, backups | Partial | Idempotency/Redis working; no DB backup (no DB) |
| 11.7 | TTL maintenance | Working | `backend/src/ttl-keeper.js`; not scheduled |
| 11.8 | Keeper monitoring | Not started | Exit code only |
| 11.9–11.14 | Health, metrics, alerting, logs, incidents, DR | Partial | Health/metrics/alert/audit/runbooks; no pager or DR drill |
| 11.15 | Key rotation/secrets | Partial | Rotation in app; no secret manager integration |

### Part 12 — Security and compliance

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 12.1 | Security review docs | Partial | `SECURITY_REVIEW.md`, `docs/audit.md`, `docs/privacy-threat-model.md` |
| 12.2 | Missing named docs | Not started | `docs/SECURITY_ARCHITECTURE.md`, `docs/PRODUCTION_SECURITY_CHECKLIST.md` |
| 12.3 | Security regression tests | Working | Auth, replay, disputes, TTL, rate limits, constant-time compare |
| 12.4 | Independent audit | Blocked | Not performed; never claim otherwise |

### Part 13 — Testing

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 13.1–13.4 | Contract unit/integration/adversarial | Working | 91 tests incl. disputes, quorum, expiry |
| 13.5–13.8 | SDK unit/integration, backend unit/integration, external sample | Working | 33 + 117 + 10 sample tests |
| 13.9 | API security tests | Partial | Key rotation, rate limit, invalid input; no fuzzing |
| 13.10–13.12 | Frontend component, browser E2E, Freighter | Partial | 31 component tests; Freighter mocked; Playwright smoke only |
| 13.13–13.14 | Testnet lifecycle, deployment verification | Blocked | No keys; evidence scripts exist |
| 13.15 | Regression tests | Working | Coverage ratchets in SDK/backend/frontend |
| 13 | Property-based tests | Partial | Randomised invariant tests in `signals.test.js`; no proptest |

### Part 14 — Testnet deployment

| # | Requirement | Status |
|---|---|---|
| Reproducible WASM + hashes | Working (`make wasm-check`) |
| Deploy current ABI | Blocked (needs funded key + approval) |
| Live bytecode matches source | **No** — predates ABI v3 |
| Lifecycle E2E on Testnet | Blocked |
| Evidence recording | Working for 2026-12-03/07 runs |

### Part 15 — Open-source readiness

| # | Requirement | Status |
|---|---|---|
| README/CONTRIBUTING/SECURITY/CoC/CHANGELOG | Working |
| Architecture/contract/SDK/API docs | Partial (`docs/architecture.md`, README; no generated API reference) |
| Issue labels | Not started (repository setting, not code) |
| External contributor onboarding | Partial |
| External adoption claims | None — correctly absent |

---

## 3. Change log for this audit pass

- Added a versioned read-only protocol API under `/v1` in the backend:
  identity profile, credential status, issuer authorization, reputation with
  explanation, dispute status, oracle registry and contract metadata. Legacy
  routes are unchanged. See `docs/api.md`. 20 new backend tests (117 total).
- Added `examples/identity-verifier`, a standalone sample that imports only the
  built `@stellar-identity/sdk` package, with 10 tests (`node --test`) covering
  the report logic and the published client surface. This is the evidence for
  Priority 2 developer integration.
- Added `docs/DEVELOPER_INTEGRATION_GUIDE.md`, `docs/api.md` and
  `docs/END_TO_END_VERIFICATION.md` (acceptance-gate evidence).
- Added the TTL keeper and its tests (previous pass, `1f71d88`).
- Change: `GET /v1/...` moved the Part 9 API row from partial to a working
  read subset; writes still use the legacy authenticated routes.

## 4. What prevents Mainnet

1. Independent security audit (none).
2. Deployed bytecode does not match current source (ABI v3 undeployed).
3. Live admin is a single key; quorum still includes the admin address.
4. No independent oracle operators.
5. No production on-call, pager or alert receiver.
6. No identity recovery/wallet rotation design, so identity loss is permanent.
7. Privacy claims beyond salted commitments are not implemented.
