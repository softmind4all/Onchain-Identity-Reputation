# Open-Source Acceptance Report

> **Historical report (2026-12-07, commit `fb1341f`).** It is kept for the
> record. The current verdict, counts and findings are in
> [`UPDATED_OPEN_SOURCE_ACCEPTANCE_REPORT.md`](UPDATED_OPEN_SOURCE_ACCEPTANCE_REPORT.md).
> Counts below are not current.

**Repository:** `softmind4all/Onchain-Identity-Reputation`
**Reviewed commit:** `fb1341f7b38cde2b01ce9b5eeeb7b0e8f51a6028` (`main`)
**Review date:** 2026-12-07
**Reviewer role:** independent code/acceptance review (not a security audit)
**Benchmark inspected:** [`agnesnaomiolim-cloud/Stellar-forge`](https://github.com/agnesnaomiolim-cloud/Stellar-forge)

This report assesses whether the repository is independently understandable,
reproducible, verifiable, and maintainable enough for open-source acceptance. It
does **not** claim that an independent security audit has been performed. None
has.

---

## 1. Repository state at review

| Item | Value |
|---|---|
| Branch | `main` |
| Head | `fb1341f` |
| `origin/main` | `fb1341f` (in sync) |
| Commits not on origin | none |
| Working tree before review | clean |
| Commits in history | 40 |
| Human contributors | 1 |
| Test files | 18 JS/TS suites (plus inline Rust test modules) |
| CI on reviewed commit | Contracts, SDK, Backend, Frontend: **success** |
| Security workflow on reviewed commit | **not run** (path filter; last green `bc72c58`) |

Deployed Testnet contracts (unchanged, preserved):

| Contract | ID | Exists on Testnet |
|---|---|---|
| soulbound-token | `CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY` | yes, creator `GB3OAGVM…` |
| credential-registry (v2) | `CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V` | yes, creator `GB3OAGVM…` |
| reputation-score (v3) | `CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2` | yes, creator `GB3OAGVM…` |
| identity-aggregator | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` | yes, creator `GB3OAGVM…` |

Read-only verification performed during this review:

- Three documented deploy transactions returned HTTP 200, `successful: true`,
  ledgers 6059155 / 6059493 / 6059161.
- All four contract IDs resolved on the public Testnet contract index with the
  documented admin as creator.
- The admin account `GB3OAG…MQINDY` has **1 signer, weight 1, thresholds
  0/0/0**. It is still a single key.

---

## 2. Benchmark comparison

Stellar-forge was inspected only for **open-source process quality**, not for
architecture or security claims. Its contribution surface is larger and more
mature (hundreds of merged PRs, a detailed `CONTRIBUTING.md` with branch naming,
PR checklist and commit examples, `SECURITY.md`, `CHANGELOG.md`, `Makefile`,
`.editorconfig`, secret scanning, coverage configuration).

What this repository already does comparably well:

- Conventional, scoped commit messages.
- Issue and PR templates.
- Four path-scoped CI workflows plus a security workflow.
- Per-contract and per-layer tests.
- Honest documentation of what is not audited or deployed.

Gaps adopted from the benchmark (safe, non-architectural):

| Benchmark practice | Gap here | Action in this pass |
|---|---|---|
| `SECURITY.md` with reporting process | absent; `CONTRIBUTING.md:103` said "report privately" with no channel | Added `SECURITY.md` |
| Pinned toolchain / Node version | absent | Added `rust-toolchain.toml`, `.nvmrc`, `engines` |
| Contribution mechanics detail | shorter CONTRIBUTING | Added branch/commit/PR guidance |
| Release notes | absent | Not added (no release process yet); listed as a follow-up |
| Make/task runner | absent | Not added; commands are documented instead |

Not copied: Stellar-forge's architecture, trust model, dependencies, or any
security assurance.

---

## 3. Acceptance-gap findings

Severity: **Critical / High / Medium / Low / Info**. A finding is only marked
fixed if the correction was run and verified in this pass.

| ID | Sev. | Area | Reference | What is wrong / missing | Why an OSS reviewer cares | Correction | Verification | Status |
|---|---|---|---|---|---|---|---|---|
| A-01 | **High** | Admin trust | Horizon account `GB3OAG…`; `docs/multisig-admin.md:191-195`; `PRODUCTION_READINESS.md:66-74` | Live admin is a single key with thresholds 0/0/0; no timelock applied | A single key can mint, revoke, whitelist issuers/oracles and rotate admin. Reviewers cannot treat the deployment as production-shaped | Apply the staged 2-of-3 migration, then the timelock (needs key holders; explicitly out of scope here) | `migrate-admin-to-multisig.sh verify` + Horizon shows 2/2/2, master 0 | **Open (operational)** |
| A-02 | **High** | Oracle trust | `TESTNET_DEPLOYMENT_EVIDENCE.md:130-131`; `PRODUCTION_READINESS.md:75-78` | Both oracles are project-run and one is the admin account; 2-of-2 is not independent | The "median quorum" claim is only meaningful with independent operators | Recruit independent operators. ABI v3 now provides on-chain provenance and a dispute window; the live bytecode predates it | `oracles()` shows independent addresses; published provenance records | **Open (operational)** |
| A-03 | **High** | Scoring | `backend/src/signals.js`; `docs/scoring-model.md` §8 | `tx_volume`, `governance` and `defi` were count-based and grindable for ~55% of the score | A reputation system whose score can be bought with dust is not credible | Backend v3 cost-weights value, deduplicates governance keys and DeFi venues, excludes self/failed/duplicate activity and penalizes bursts | `tests/signals.test.js` (18 tests incl. randomized invariants) + model doc §8 | **Partially fixed** (canonical governance and economic decay open; contract ABI unchanged) |
| A-04 | Medium | OSS process | repository root (absent); `CONTRIBUTING.md:103` | No `SECURITY.md` or private disclosure channel | Reviewers and reporters need a safe way to report issues | Added `SECURITY.md` | File exists; links resolve; `CONTRIBUTING.md` updated | **Fixed** |
| A-05 | Medium | Reproducibility | `CONTRIBUTING.md:28`; `README.md:108`; package manifests | No Rust/Node pin; CONTRIBUTING says Node 20+ while Next 16 needs 20.9+ | "Works on my machine" is unverifiable; reviewers cannot reproduce CI | Added `rust-toolchain.toml`, `.nvmrc` (22), `engines >=20.9`; corrected docs | `npm ci` in all three packages; `cargo test`; `.nvmrc` matches CI | **Fixed** |
| A-06 | Medium | Dependencies | `Cargo.lock` (`serde_json 1.0.154`) | Two new RustSec advisories published 2026-12-06 made `cargo audit` fail | The security gate was red after the docs claimed it was clean | Targeted lockfile bump to `serde_json 1.0.157` (host/build-only dependency) | `cargo audit` exit 0; 73 tests; reproducible 5-artifact wasm manifest | **Fixed** |
| A-07 | Medium | Docs consistency | `TESTNET_DEPLOYMENT_EVIDENCE.md:1-6` vs `docs/testnet-deployment.md` | Two deployment records can drift; the root one lacked the 2026-12-07 re-check | Reviewers cannot tell which is authoritative | Declared the root file canonical evidence, `docs/` the runbook; added the re-check | Cross-links and identical contract IDs | **Fixed** |
| A-08 | Medium | Privacy | `contracts/credential-registry/src/lib.rs:167`; `docs/privacy-threat-model.md` PR-1 | Contract accepts any 32 bytes, so a bare SHA-256 remains possible | Predictable documents can be confirmed on chain; holders are linkable | Issuer-side salted helper shipped; contract enforcement needs v2 | `sdk/src/__tests__/commitment.test.ts` (15 tests) | **Partially fixed** (adoption/contract v2 open) |
| A-09 | Medium | Lifecycle | `contracts/credential-registry/src/lib.rs:39`, `:259` | TTL extends ~100k ledgers (~5.8 days); `credential_count` does not bump each key it scans | Idle credentials can archive and silently become invalid | Longer TTL and/or keeper; bump each read key. Read-based keeper implemented (`npm run keeper`) | Keeper unit tested; longer TTL still needs redeploy and a live-network TTL test | **Partially fixed** (keeper shipped; redeploy open) |
| A-10 | Low | Dead code | `contracts/shared/constants.rs`, `contracts/shared/errors.rs` | Not a workspace crate; unused | Confuses reviewers about where constants live | Wire in or remove in a later cleanup | `cargo test` + grep | **Open** |
| A-11 | Low | Frontend evidence | `app/__tests__/freighter.test.ts` | Freighter is mocked; no real browser E2E | "Connect wallet and complete workflow" is not proven end to end | Add Playwright + a mocked permission flow, or a recorded manual run | Browser test in CI | **Not tested** |
| A-12 | Low | Testnet E2E | `.github/workflows/testnet-e2e.yml` | Gated and not executed in this pass (no secret) | Live execution evidence is from 2026-12-03, not this commit | Re-run with a funded Testnet key | Workflow run + tx hashes | **Blocked** (no credentials) |
| A-13 | Info | CI coverage | `.github/workflows/security.yml:5-10` | Security workflow only triggers on lockfiles/workflow | A source-only commit shows no security run | Accept weekly schedule + lockfile trigger, or broaden paths | Next relevant PR run | **Accepted** |
| A-14 | Info | Release process | `sdk/package.json` | Version 0.1.0, no tags, no CHANGELOG | Consumers lack a versioned artifact | Add release/versioning process | Tag + changelog | **Open (non-blocking)** |

---

## 4. Verification results

Commands were run from the reviewed commit after a clean `npm ci`.

### Passed

| Check | Result |
|---|---|
| `cargo fmt --all -- --check` | pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| `cargo test --workspace` | **91 passed, 0 failed** (3 ignored gas benchmarks) |
| `cargo build --workspace --target wasm32v1-none --release` | **5 WASM artifacts** |
| `cargo audit` | **exit 0** (2 allowed unmaintained warnings; 2 documented advisory ignores) |
| SDK `npm ci` / `npm run build` / `npm run lint` | pass |
| SDK `npm test` | **33 passed, 1 skipped** |
| Backend `npm ci` / `npm test` | **80 passed, 10 suites** |
| App `npm ci` / `npm test` | **31 passed, 6 suites** |
| App `npm run build` (Next 16.5.0) | pass |
| `npm audit --omit=dev` (sdk, backend, app) | **0 vulnerabilities** each |
| `npm audit --audit-level=high` (sdk, backend, app) | pass |
| CI on `fb1341f` (GitHub Actions API) | Contracts, SDK, Backend, Frontend: **success** |
| Testnet deploy transactions (3 sampled) | HTTP 200, `successful: true` |
| Testnet contract IDs (4) | resolve publicly; creator is the documented admin |
| Live admin (read-only) | 1 signer, thresholds 0/0/0 |

### Failed

None.

### Blocked

| Item | Reason |
|---|---|
| Testnet E2E workflow (`STELLAR_IDENTITY_E2E=1`) | No Testnet admin secret in this environment |
| Real Freighter browser flow | No browser/wallet extension available |
| Byte-for-byte WASM comparison with deployed artifacts | Deployed hashes were produced by `stellar contract build` 30.0.1; the optimizer is not installed here |

### Not tested

- Mainnet (prohibited).
- Load, gas, and soak budgets.
- Independent security audit (not performed).
- Lightning/restore keeper behaviour under real archival.

---

## 5. Feature-to-evidence matrix

Maturity labels: **Implemented** (code exists) · **Local** (tests run here) ·
**CI** (workflow green on `fb1341f`) · **Testnet** (recorded live evidence) ·
**Audited** (independent).

| Feature | Implementation | Test file | Test result | Testnet evidence | Maturity | Remaining limitation |
|---|---|---|---|---|---|---|
| Soulbound mint / revoke / non-transfer | `contracts/soulbound-token/src/lib.rs` | same file | 11 pass | mint `9ae080…`, revoke `6e07e5…` | Impl · Local · CI · Testnet | Live bytecode predates `transfer_admin` |
| Credential issue / verify / revoke / expiry | `contracts/credential-registry/src/lib.rs` | same file | 12 pass | issue `cea185…`, revoke `b657de…` | Impl · Local · CI · Testnet | TTL ~5.8 days; no v2 on chain |
| Active vs expired replacement | `credential-registry::issue` | same file | pass | not separately exercised live | Impl · Local · CI | Source ahead of deployed bytecode |
| Oracle auth + quorum + median | `contracts/reputation-score/src/lib.rs` | same file | 25 pass | 2-of-2 median 637 | Impl · Local · CI · Testnet | Oracles not independent |
| Stale-signal expiry (v2) | `reputation-score` (`max_signal_age`, `version`) | same file | 5 new pass | not deployed | Impl · Local · CI | Source only |
| Cross-contract profile aggregation | `contracts/identity-aggregator/src/lib.rs` | same file | 8 pass | profile `637` | Impl · Local · CI · Testnet | No upgrade path for live bytecode |
| Timelock schedule/execute/cancel | `contracts/timelock-controller/src/lib.rs` | same file | 14 pass | not deployed | Impl · Local · CI | Not applied to live admin |
| Backend rate limiting | `backend/src/rate-limit.js` | `tests/rate-limit*.test.js` | pass | n/a | Impl · Local · CI | Multi-replica needs Redis |
| Backend auth (constant-time) | `backend/src/app.js:73,86` | `tests/app.test.js` | pass | n/a | Impl · Local · CI | API-key model only |
| Idempotent submissions | `backend/src/idempotency.js` | `tests/idempotency.test.js` | pass | n/a | Impl · Local · CI | In-process store only |
| Structured audit log | `backend/src/audit-log.js` | `tests/audit-log.test.js` | pass | n/a | Impl · Local · CI | Metrics and alert hooks implemented; receiver not configured |
| SDK simulate/sign/submit/confirm | `sdk/src/client.ts` | `sdk/src/__tests__` | 30 pass | lifecycle 2026-12-03 | Impl · Local · CI | E2E gated, not run here |
| Browser/server signing boundary | `sdk/src/browser.ts` | `browser-entry.test.ts` | pass | n/a | Impl · Local · CI | Upstream stellar-sdk still bundles dead `KeypairSigner` |
| Salted commitments | `sdk/src/commitment.ts` | `commitment.test.ts` | 15 pass | n/a | Impl · Local · CI | Contract does not enforce it |
| Freighter connect + workflow | `app/src/lib/freighter.ts` | `app/__tests__/freighter.test.ts` | 25 pass (mocked) | manual UI, 2026-12-03 | Impl · Local · CI · Testnet (manual) | No real browser E2E |
| Nonce CSP / network guard | `app/src/lib/csp.ts`, `network.ts`, `proxy.ts` | `csp.test.ts`, `network.test.ts` | pass | n/a | Impl · Local · CI | `'unsafe-inline'` styles |
| CI pipelines | `.github/workflows/*.yml` | n/a | 4 green on `fb1341f` | n/a | CI | Security workflow path-limited |
| Independent audit | — | — | — | — | **Not performed** | Required before Mainnet |

---

## 6. Security and reliability review

| Priority | Finding | Status |
|---|---|---|
| 1. Admin key management | Live single key, thresholds 0/0/0; staged 2-of-3 + timelock implemented, not applied | **Open** (A-01) |
| 2. Oracle independence / quorum manipulation | Median resists a minority, not a majority; both live oracles are project-run, one is admin | **Open** (A-02) |
| 3. Reputation after credential revocation | Score is oracle-fed and not recomputed on revocation; stale expiry now exists in source v2 | **Partially fixed** |
| 4. Browser vs server signing | `/browser` omits `KeypairSigner`; bundle has no `sdk/dist/signer` or `node:crypto`; upstream dead symbol remains | **Verified** |
| 5. Authorization / reinitialization | `require_auth` on every privileged write; `initialize` single-use | **Verified** |
| 6. TTL / lifecycle | 100k-ledger extension (~5.8 days); instance/persistent bumps on access; `credential_count` misses per-key bumps | **Open** (A-09) |
| 7. Privacy | Unsalted hash still accepted; salted helper shipped; linkability documented | **Partially fixed** (A-08) |
| 8. API abuse / rate limiting / idempotency | Fixed-window limiter (memory/Redis), explicit `TRUST_PROXY`, constant-time keys, idempotency, audit log | **Verified** (Redis multi-replica untested) |
| 9. Dependency vulnerabilities | Runtime npm 0; high gate passes; `serde_json` advisories patched; 2 documented host-only Rust ignores | **Fixed/verified** (A-06) |
| 10. Deployment / upgrade strategy | No upgrade path; redeploy + aggregator rotation documented; timelock runbook exists | **Open** (design) |

Explicit non-claim: **no independent security audit exists.** A green test suite
is not an audit.

---

## 7. Documentation changes in this pass

| File | Change |
|---|---|
| `OPEN_SOURCE_ACCEPTANCE_REPORT.md` | New: this report, gap audit and feature matrix |
| `SECURITY.md` | New: supported versions, private reporting, scope, known limitations |
| `rust-toolchain.toml`, `.nvmrc` | New: reproducible toolchain/Node pins |
| `sdk/package.json`, `backend/package.json`, `app/package.json` | Added `license`, `repository` (SDK), `files` (SDK), `engines` |
| `CONTRIBUTING.md` | Node 20.9+, timelock in structure, branch/commit/PR guidance, SECURITY.md link |
| `README.md` | Problem statement, acceptance/security links, toolchain note |
| `TESTING.md` | Acceptance-run results, blocked/not-tested list, audit result |
| `TESTNET_DEPLOYMENT_EVIDENCE.md` | 2026-12-07 re-verification, canonical-source note, source-vs-deployed note |
| `SECURITY_REVIEW.md` | Acceptance addendum (new advisories, CI, policy) |
| `PRODUCTION_READINESS.md` | Open-source acceptance verdict cross-reference |
| `Cargo.lock` | `serde_json` 1.0.154 → 1.0.157 (patch advisory fix) |

No deployed contract state, keys, or Testnet resources were changed. Nothing was
pushed.

---

## 8. Final acceptance assessment

### Verdict

**Conditionally Ready for open-source review and contribution.**
**Not Ready for production or Mainnet.**

The repository is now independently understandable, reproducible from a clean
checkout, green on all local suites and four CI workflows, and honest about its
trust model. The remaining conditions are architectural/operational, not
documentation polish.

### Top five remaining blockers

1. **Single-key admin with no timelock** (A-01).
2. **Oracles are not independently operated** (A-02).
3. **Reputation signals remain partly gameable** (A-03): backend v3 removes
   count-based grinding, but the governance signal is still a heuristic and
   there is no economic decay or on-chain enforcement.
4. **No independent security audit** (A-08/A-14 context).
5. **No upgrade/migration path and short TTL** for three live contracts (A-09).

### Completed improvements (verified)

- Added `SECURITY.md`, `rust-toolchain.toml`, `.nvmrc`, package `engines`/
  `license`/`repository`.
- Fixed two new `serde_json` RustSec advisories without a breaking upgrade;
  `cargo audit` now exits 0.
- Made the deployment evidence single-sourced and added a read-only 2026-12-07
  re-verification.
- Corrected CONTRIBUTING/README environment guidance.
- Re-ran every suite and the WASM build from a clean install.
- Backend scoring v3 with explainable breakdowns, Prometheus `/metrics`, and
  constant-time API-key rotation.
- Salted-commitment generation in the frontend and an SDK `./commitment`
  subpath that avoids the client/Stellar-SDK dependency.

### Outstanding technical risks

- Admin compromise, oracle collusion, residual score gaming (heuristic
  governance, no decay), archived state, unsalted commitment *adoption*,
  no slashing, no real-extension browser E2E. Dispute governance, alert hooks
  and an optional Redis idempotency store are implemented in source; the live
  contracts predate them and no alert receiver is configured.

### Missing evidence

- Independent audit report.
- Testnet E2E run against `fb1341f`.
- Real Freighter/browser workflow recording.
- Byte-identical WASM reproduction of the deployed artifacts.
- Load/gas/soak numbers.

### Next actions (priority order)

1. Apply the 2-of-3 admin migration, replace the admin-address oracle, then
   finalize; deploy the timelock and hand over `reputation-score`.
2. Add independent oracle operators and publish provenance. Provenance and the
   dispute window exist in source ABI v3; deploy them, then exercise a dispute
   on Testnet.
3. Replace count-based signals with cost-weighted/diminishing signals.
4. Commission an independent audit of contracts, oracle trust, and admin flows.
5. Plan the contract v2 redeploy (longer TTL, `transfer_admin` on the three live
   contracts, optional commitment enforcement) with a rehearsed rollback.
6. Add browser E2E coverage and a Redis-backed idempotency/rate-limit runbook.
7. Add a release/tag process and CHANGELOG.

### Post-acceptance hardening (2026-12-07)

Implemented after the initial verdict, and verified locally unless noted:

- **Conformance test** pins revocation semantics: credential state updates
  immediately, the oracle-fed score on the next submission.
- **Version identity** clarified in code and evidence: `version()` is an ABI
  version; deployed bytecode is identified by wasm hash.
- **Coverage ratchets** for SDK, backend and frontend, enforced by
  `npm run test:coverage` in CI.
- **Security workflow runs on every push/PR**, not only lockfile changes, and
  adds `gitleaks` plus `dependency-review`.
- **Browser smoke test** (Playwright) covers the rendered dashboard, CSP nonce
  and the no-extension path; the wallet adapter now fails fast instead of
  hanging.
- **Read-only verification**: `make evidence` and `make admin`, plus `make
  verify` for the full local gate.
- **Release/contributor scaffolding**: `CHANGELOG.md`, `CODEOWNERS`,
  `docs/roadmap.md`, `docs/release-process.md`.
- **Reproducible WASM**: `scripts/build-wasm.sh` + `contracts/wasm-manifest.json`,
  verified by a clean rebuild and enforced in the contracts workflow.
- **Property tests**: seeded random signals for score bounds/monotonicity and
  quorum non-increase (91 contract tests total).
- **Benchmarks**: contract CPU/memory baselines and a backend load harness,
  with numbers in `docs/benchmarks.md`.

The verdict is unchanged: **Conditionally Ready** for review. The live
single-key admin, non-independent oracles, absent independent audit and
source/deployed bytecode gap still require keys, third parties, or a redeploy.

## Reviewer checklist

Run from a clean checkout:

```bash
# Contracts
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace                    # expect 91 passed
cargo build --workspace --target wasm32v1-none --release   # expect 5 .wasm
cargo audit                               # expect exit 0, 2 warnings

# SDK
cd sdk && npm ci && npm run build && npm run lint && npm test   # 30 pass, 1 skip

# Backend
cd ../backend && npm ci && npm test        # 52 pass

# Frontend
cd ../app && npm ci && npm test            # 25 pass
npm run build                              # Next 16 production build

# Reproducibility
node --version                             # must be >= 20.9 (.nvmrc: 22)
rustup show active-toolchain               # stable, per rust-toolchain.toml

# Evidence
# - Contract IDs and tx hashes: TESTNET_DEPLOYMENT_EVIDENCE.md
# - Feature matrix: section 5 above
# - Explicit non-claims: SECURITY.md, PRODUCTION_READINESS.md
```

Acceptance should be granted for **public review and contribution**, with the
understanding that the deployment remains Testnet-only, single-key controlled,
and unaudited.
