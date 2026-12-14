# Testing Guide

This document describes how to reproduce the local verification suite and
records the results from the latest acceptance run on **2026-12-14**
(commit on `main`; see `docs/evidence/upgrade-2026-12-14.txt`).

All commands are run from the repository root unless noted.

---

## 0. One command

```bash
make install    # npm ci in sdk/, backend/, app/
make verify     # contracts + SDK + backend + frontend
make wasm-check # rebuild and compare the published WASM hashes
make bench      # contract gas + backend load baselines
```

Coverage thresholds are enforced by `npm run test:coverage` in each JS package;
they are regression ratchets, not aspirational targets. `make evidence` and
`make admin` are read-only checks of public Testnet state.

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Rust | 1.100.1 (via rustup) | `rust-toolchain.toml` pins the exact release and components |
| WASM targets | `wasm32v1-none`, `wasm32-unknown-unknown` | installed by `rust-toolchain.toml` |
| Node.js | 24.22.2 (CI and `.nvmrc` use 22) | Next.js 16 requires Node **>= 20.9** |
| npm | 11.19.1 | CI uses npm from Node 22 |
| Stellar CLI | 30.0.1 | Optional locally; only needed for `stellar contract build` and deployment |

```bash
rustup target add wasm32v1-none wasm32-unknown-unknown
rustup component add rustfmt clippy
```

The Testnet integration test additionally needs deployed contract IDs and a
Testnet secret; it is skipped by default.

---

## 2. Contracts (Rust)

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --workspace --target wasm32v1-none --release
```

If the Stellar CLI is installed, `stellar contract build` is equivalent for the
optimized WASM artifacts.

Latest result:

| Check | Result |
|---|---|
| `cargo fmt --all -- --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | **123 passed**, 0 failed (3 ignored gas benchmarks) |
| `./scripts/build-wasm.sh --check` | 5 contracts match manifest |

Test breakdown (latest validation run):

| Crate | Tests |
|---|---|
| `credential-registry` | 23 passed, 1 ignored |
| `identity-aggregator` | 9 passed, 1 ignored |
| `reputation-score` | 56 passed, 1 ignored |
| `soulbound-token` | 21 passed |
| `timelock-controller` | 14 passed |

---

## 3. SDK

```bash
cd sdk
npm ci
npm run lint
npm run build
npm test
```

| Check | Result |
|---|---|
| `npm run lint` | Pass (ESLint 10 flat config, 0 errors) |
| `npm run build` | Pass (`tsc`) |
| `npm test` | **63 passed**, 1 skipped (opt-in Testnet E2E), 8 suites passed |

The SDK Jest config transpiles `@stellar/stellar-sdk`'s ESM-only dependencies
with Babel so the real packages are exercised rather than mocked.

### Testnet integration test (opt-in)

```bash
cd sdk
STELLAR_IDENTITY_E2E=1 \
E2E_INITIALIZE=0 \
STELLAR_ADMIN_SECRET=... \
SOULBOUND_CONTRACT=... \
CREDENTIAL_CONTRACT=... \
REPUTATION_CONTRACT=... \
AGGREGATOR_CONTRACT=... \
npm test -- --runInBand src/__tests__/testnet.integration.test.ts
```

This test is **not** part of the default run and was **not executed** in the
2026-12-14 pass; live Deployment 4 evidence was produced by the dedicated
lifecycle scripts and read-only checks. The last recorded live runs are in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

---

## 4. Backend

The backend depends on the built SDK (`file:../sdk`), so build it first.

```bash
cd sdk && npm ci && npm run build
cd ../backend
npm ci
npm test
```

Latest result: **133 passed**, 0 failed, across 14 suites:

| Suite | Coverage |
|---|---|
| `tests/app.test.js` | Health, signals + breakdown, auth, key rotation, issuer/oracle management, error paths, constant-time comparison |
| `tests/rate-limit.test.js` | Quota enforcement, HTTP 429, headers, window reset, per-client isolation, shared store across instances, trusted-proxy behavior, `/health` exemption |
| `tests/rate-limit-store.test.js` | Memory store windows, Redis store keys/expiry, `TRUST_PROXY` parsing |
| `tests/horizon.test.js` | Horizon pagination/retry behavior |
| `tests/signals.test.js` | Cost-weighted scoring, saturating curves, self-transfer/duplicate/failed-tx exclusion, burst penalties, distinctness, age continuity, randomized invariants |
| `tests/metrics.test.js` | Prometheus counter/histogram rendering, label escaping, bounded route labels, `/metrics` |
| `tests/idempotency.test.js` | Replay, in-flight 409, 5xx retry, TTL expiry, invalid key |
| `tests/redis-idempotency-store.test.js` | Atomic claim, result storage, TTL, corrupt entries, startup validation |
| `tests/alerting.test.js` | Alert payloads, de-duplication, webhook delivery, failure isolation |
| `tests/audit-log.test.js` | JSON record shape, sink failures, accepted/failed/rejected/replayed events |
| `tests/ttl-keeper.test.js` | Keeper index validation/de-duplication, sequential execution (peak in-flight 1), `extendTo` forwarding, per-contract probes, mandatory signer, transaction submission, unconfigured-contract skipping, failure collection |
| `tests/protocol-api.test.js` | `/v1` contract metadata, identity, credential valid/expired/absent, issuer, reputation explanation, disputes, oracle pagination, error-code mapping |
| `tests/protocol-reader.test.js` | Reader metadata, missing-contract errors before SDK import, source-account requirement |

### Rate limiter behavior

The API throttles every route except `/health`:

| Variable | Default |
|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` |
| `RATE_LIMIT_MAX` | `120` |
| `RATE_LIMIT_STORE` | `memory` (`memory` or `redis`) |
| `REDIS_URL` | — (required for `redis` stores) |
| `IDEMPOTENCY_STORE` | `memory` (`memory` or `redis`) |
| `ALERT_WEBHOOK_URL` | — (optional alert webhook) |
| `TRUST_PROXY` | `false` |

Exceeding the quota returns **HTTP 429** with `Retry-After` and
`{ "error": "rate limit exceeded", "retryAfterSeconds": N }`.

With `RATE_LIMIT_STORE=memory` each process enforces its own quota; use
`redis` when running more than one replica. Startup fails if the Redis store is
unreachable, rather than silently falling back to per-instance limits.
`TRUST_PROXY` is off by default so `X-Forwarded-For` cannot be spoofed; set it
to the hop count or CIDRs of the proxies you operate. Store outages fail open
(requests are allowed and the error is logged) so Redis cannot take the API
down.

---

## 5. Frontend

```bash
cd sdk && npm ci && npm run build
cd ../app
npm ci
npm test
npm run build
```

| Check | Result |
|---|---|
| `npm test` | **53 passed**, 9 suites |
| `npm run build` | Pass (Next.js 16.5.0, Turbopack) |

The suite covers the shared components plus the network guard
(`__tests__/network.test.ts`), the CSP builder (`__tests__/csp.test.ts`), the
salted-commitment helper used by the issuance form
(`__tests__/commitment.test.ts`) and the dispute validation/panel tests
(`__tests__/dispute.test.ts`, `__tests__/DisputePanel.test.tsx`).
`next build` also type-checks `src/proxy.ts`, which emits the CSP and nonce.

`next.config.js` sets `turbopack.root` to the repository root so Turbopack can
resolve the `file:../sdk` symlink, which points outside `app/`. Without it, the
Next 16 build fails with `Module not found: Can't resolve '@stellar-identity/sdk'`.

`next lint` is deprecated/removed in Next 16; the app now uses ESLint 10 flat
configuration (`npm run lint`, covering `src` and `e2e`). Type checking also runs
as part of `next build`.

---

## 6. Dependency audit

```bash
for p in sdk backend app; do (cd "$p" && npm audit); done
```

- Runtime tree (`npm audit --omit=dev`): **0 vulnerabilities** in all three.
- `npm audit --audit-level=high`: **pass**. Low-severity `npm audit` still
  reports moderate, dev-only `glob` advisories through Jest 29; there is no
  non-breaking fix.
- `cargo audit`: **exit 0**. Two advisories in `soroban-env-host`'s host-only
  tree are documented ignores in `.cargo/audit.toml`; two `serde_json`
  advisories published 2026-12-06 were fixed by a targeted lockfile bump to
  1.0.157.

Details and the before/after table are in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

---

## 7. What CI runs

| Workflow | Trigger | Steps |
|---|---|---|
| `.github/workflows/contracts.yml` | `contracts/**`, Cargo files | fmt, clippy, test, reproducible WASM build + manifest check |
| `.github/workflows/sdk.yml` | `sdk/**` | `npm ci`, build, lint, tests with coverage thresholds |
| `.github/workflows/backend.yml` | `backend/**`, `sdk/**` | build SDK, tests with coverage thresholds |
| `.github/workflows/frontend.yml` | `app/**`, `sdk/**` | build SDK, tests with coverage, Playwright E2E (which builds and serves a production build) |
| `.github/workflows/security.yml` | **every push/PR**, weekly | `cargo audit`, npm audit (high + runtime-only), `gitleaks` |
| `.github/workflows/testnet-e2e.yml` | manual dispatch | gated Testnet lifecycle |

CI and `.nvmrc` pin Node 22; local runs here used Node 24. Both satisfy
Next.js 16's `>= 20.9` requirement. Browser E2E needs Chromium and its system
libraries; CI installs them with `npx playwright install --with-deps chromium`.

---

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `cargo: command not found` | Add `$HOME/.cargo/bin` to `PATH` or install rustup |
| `Module not found: @stellar-identity/sdk` during `next build` | Build the SDK first and keep `turbopack.root` pointed at the repository root |
| Backend tests fail loading `uint8array-extras` as ESM | The backend suite runs with `--experimental-vm-modules`; keep the `sdk` build current and use the provided `npm test` script |
| `Failed to type check` on `jest.fn()` mocks | Type the mock explicitly: `jest.fn<FreighterSign>()` |
| Tests hang after completion | Backend scripts use `--forceExit`; the rate limiter's cleanup timer is `unref`'d |

---

## 9. Known gaps

- Browser smoke coverage exists (`app/e2e/ui.spec.ts`, 4 Playwright tests);
  the lending web gateway has 2 Playwright tests using a mocked Freighter
  postMessage bridge. Real Freighter extension runs are recorded in
  `docs/evidence/freighter-run.txt` and
  `docs/evidence/deployment4-real-freighter-extension-flow.txt` (lending
  gateway connect/SEP-53/disclosure on Deployment 4); they are not automated in
  CI.
- Coverage thresholds are per-module for the SDK and app (Jest's global
  threshold double-counts harness files under ts-jest/next-jest); the backend
  uses a global floor.
- No load, gas, or size-budget benchmarks.
- The opt-in SDK Testnet integration test was not run in the final validation
  run; live Deployment 4 evidence comes from the recorded lifecycle scripts and
  read-only checks.
- `cargo audit` runs in CI; two advisories in `soroban-env-host`'s host-only
  dependency tree are documented ignores in `.cargo/audit.toml`.
- Deployment 3 (live hosted services) has the 2-of-3 admin and timelock holding
  all four protocol contract admins, but all signer keys are project-workspace
  controlled. Deployment 4 is the single-admin validation deployment from
  current source; hosted services remain on Deployment 3. Raw uploaded WASM
  hashes differ from path-remapped manifest hashes and both are recorded in
  `TESTNET_DEPLOYMENT_EVIDENCE.md`.
- No independent audit, independent oracle operators or Mainnet deployment.

## 10. Acceptance run (2026-12-07, `fb1341f`)

| Layer | Result |
|---|---|
| Contracts | 106 tests; fmt, clippy, reproducible 5-contract wasm manifest, `cargo audit` all pass |
| SDK | clean `npm ci`; build, lint, 33 tests pass (1 Testnet test skipped) |
| Backend | clean `npm ci`; 80 tests pass (scoring v3, metrics, key rotation, alerting, shared idempotency) |
| CI | Contracts/SDK/Backend/Frontend workflows green on `fb1341f` |
| Security workflow | did not run on `fb1341f` (lockfile-only trigger); last green `bc72c58` |
| Testnet | deployment IDs and 3 deploy transactions re-checked read-only; E2E not re-run |

## 11. Acceptance run (2026-12-11, `120b57c`)

| Layer | Result |
|---|---|
| Contracts | 106 tests; fmt, clippy, 5-contract wasm manifest check pass; 3 ignored gas benchmarks |
| SDK | build and ESLint pass; 33 tests pass, 1 Testnet test skipped |
| Backend | 80 tests pass across 10 suites |
| Frontend | 31 tests pass across 6 suites |
| CI | Contracts and Security audits green on `main`; dependency review is not run because the repository Dependency Graph is disabled |
| Testnet | evidence not re-run in this pass; deployed bytecode predates ABI v3 |

## 12. Standalone SDK sample (`examples/identity-verifier`)

```bash
cd sdk && npm ci && npm run build
cd ../examples/identity-verifier && npm install && npm test
```

Latest result: **10 passed**. The sample imports only the built
`@stellar-identity/sdk` package; tests cover report logic with fake clients and
the published client surface. No network or funded account is needed.

## 13. Acceptance run (2026-12-11, `1f71d88`)

| Layer | Result |
|---|---|
| Backend | 97 tests pass across 11 suites; coverage 83.75% statements / 85.48% lines, above the ratchet; `ttl-keeper.js` at 96.34% statements |
| TTL keeper CLI | Exits 2 with a clear message when `TTL_KEEPER_INDEX` is missing; live-network run not performed (no funded account or RPC access here) |
| Contracts, SDK, Frontend | Unchanged in this pass |

See [`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md) for
the full gap audit and feature-to-evidence matrix.

## 14. Acceptance run (2026-12-14)

| Layer | Result |
|---|---|
| Contracts (2026-12-14 validation pass) | 123 passed, 0 failed, 3 ignored gas benchmarks (credential 23, aggregator 9, reputation 56, soulbound 21, timelock 14); fmt, clippy pass; 5/5 wasm manifest check pass after intentional manifest refresh |
| SDK | build, lint pass; 8 suites / 63 tests pass, 1 opt-in Testnet test skipped (dual-auth auth-entry/handoff tests included) |
| Backend | 133 tests pass across 14 suites (including sequential TTL keeper and `extendTo` forwarding tests) |
| Main app | lint pass; 9 suites / 53 unit tests (incl. `DisputePanel`/`dispute.ts`); production build passes; 4 Playwright browser tests pass |
| Lending example | root CLI/web-shared tests 22 pass; web lint/typecheck/6 unit tests/production build pass; live Playwright 2 tests pass against Deployment 4 (mocked Freighter bridge) |
| Other examples | dao-governance 15 pass; identity-verifier 10 pass |
| Testnet | Deployment 3 live; Deployment 4 validation deployment lifecycle 16 lifecycle txs SUCCESS, 5 expected on-chain failures, recovery begin/cancel/complete evidence, SDK dual-auth recovery all-in-one and handoff rehearsal SUCCESS with state restored, TTL keeper rehearsal 11/11 SUCCESS (15 entries extended), external lending CLI/browser evidence, real Freighter/Varial 5.54.0 extension lending flow (connect, SEP-53, policy read, disclosure accepted) |
| Known gaps | No independent audit or independent validators; oracle operators project-controlled; real Freighter extension not automated for main-app recovery handoff UI or dispute UI, and current D4 extension run shows negative eligibility because token was recovered; TTL archival/restore drill and keeper scheduling not done; event history bounded by RPC window |

Raw output: [`docs/evidence/deployment4-contracts-verification.txt`](docs/evidence/deployment4-contracts-verification.txt),
[`docs/evidence/deployment4-npm-verification.txt`](docs/evidence/deployment4-npm-verification.txt),
[`docs/evidence/deployment4-examples-verification.txt`](docs/evidence/deployment4-examples-verification.txt),
[`docs/evidence/dual-auth-verification.txt`](docs/evidence/dual-auth-verification.txt),
[`docs/evidence/ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt),
[`docs/evidence/deployment4-ttl-keeper-rehearsal.txt`](docs/evidence/deployment4-ttl-keeper-rehearsal.txt),
[`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json),
[`docs/evidence/deployment4-app-e2e.txt`](docs/evidence/deployment4-app-e2e.txt),
[`docs/evidence/deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt),
[`docs/evidence/deployment4-real-freighter-extension-flow.txt`](docs/evidence/deployment4-real-freighter-extension-flow.txt),
[`docs/evidence/readonly-testnet-and-dependency-checks-2026-12-14.txt`](docs/evidence/readonly-testnet-and-dependency-checks-2026-12-14.txt),
[`docs/evidence/README.md`](docs/evidence/README.md) for the full Deployment 4
evidence index including lifecycle JSON, recovery evidence, and transaction
verification.
