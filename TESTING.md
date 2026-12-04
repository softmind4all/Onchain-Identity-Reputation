# Testing Guide

This document describes how to reproduce the local verification suite and
records the results from the latest run on **2026-12-04**.

All commands are run from the repository root unless noted.

---

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Rust | stable (installed via rustup) | `rustfmt` and `clippy` components |
| WASM targets | `wasm32v1-none`, `wasm32-unknown-unknown` | `rustup target add ...` |
| Node.js | 24.22.2 (CI uses 20) | Next.js 16 requires Node **>= 20.9** |
| npm | 11.19.1 | CI uses npm from Node 20 |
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
| `cargo test --workspace` | **39 passed**, 0 failed |
| `cargo build --workspace --target wasm32v1-none --release` | 4 contracts built |

Test breakdown:

| Crate | Tests |
|---|---|
| `credential-registry` | 10 |
| `identity-aggregator` | 6 |
| `reputation-score` | 13 |
| `soulbound-token` | 10 |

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
| `npm test` | **15 passed**, 1 skipped (Testnet E2E) |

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
2026-12-04 pass (no Testnet secret was available in the environment). The last
recorded live run is in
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

Latest result: **27 passed**, 0 failed, across 4 suites:

| Suite | Coverage |
|---|---|
| `tests/app.test.js` | 21 tests: health, signals, auth, issuer/oracle management, error paths |
| `tests/rate-limit.test.js` | 6 tests: quota enforcement, HTTP 429, headers, window reset, per-client isolation, `/health` exemption |
| `tests/horizon.test.js` | Horizon pagination/retry behavior |
| `tests/signals.test.js` | Signal normalization and the five-signal model |

### Rate limiter behavior

The API throttles every route except `/health`:

| Variable | Default |
|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` |
| `RATE_LIMIT_MAX` | `120` |

Exceeding the quota returns **HTTP 429** with `Retry-After` and
`{ "error": "rate limit exceeded", "retryAfterSeconds": N }`. See
[`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) for the process-local limitation and
the proxy (`trust proxy`) caveat.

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
| `npm test` | **10 passed**, 3 suites |
| `npm run build` | Pass (Next.js 16.5.0, Turbopack) |

`next.config.js` sets `turbopack.root` to the repository root so Turbopack can
resolve the `file:../sdk` symlink, which points outside `app/`. Without it, the
Next 16 build fails with `Module not found: Can't resolve '@stellar-identity/sdk'`.

`next lint` is deprecated/removed in Next 16; the app has no active ESLint
configuration. Type checking runs as part of `next build`.

---

## 6. Dependency audit

```bash
for p in sdk backend app; do (cd "$p" && npm audit); done
```

Latest result: **0 vulnerabilities** in all three packages. Details and the
before/after table are in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

---

## 7. What CI runs

| Workflow | Trigger | Steps |
|---|---|---|
| `.github/workflows/contracts.yml` | `contracts/**`, Cargo files | fmt, clippy, test, `wasm32v1-none` build |
| `.github/workflows/sdk.yml` | `sdk/**` | `npm ci`, build, lint, test |
| `.github/workflows/backend.yml` | `backend/**`, `sdk/**` | build SDK, backend tests |
| `.github/workflows/frontend.yml` | `app/**`, `sdk/**` | build SDK, frontend tests, production build |
| `.github/workflows/testnet-e2e.yml` | manual dispatch | gated Testnet lifecycle |

CI pins Node 20; local runs here used Node 24. Both satisfy Next.js 16's
`>= 20.9` requirement.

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

- No browser/end-to-end UI tests (Freighter is mocked).
- No load, gas, or size-budget benchmarks.
- No coverage thresholds enforced.
- The Testnet E2E test is manual and was not run in this pass.
- Rust dependencies are not scanned by `cargo audit` yet.
