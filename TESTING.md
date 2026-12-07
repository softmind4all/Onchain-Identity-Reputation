# Testing Guide

This document describes how to reproduce the local verification suite and
records the results from the latest run on **2026-12-07** (commit `6c056e1`).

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
| `cargo test --workspace` | **70 passed**, 0 failed |
| `cargo build --workspace --target wasm32v1-none --release` | 5 contracts built |

Test breakdown:

| Crate | Tests |
|---|---|
| `credential-registry` | 12 |
| `identity-aggregator` | 8 |
| `reputation-score` | 25 |
| `soulbound-token` | 11 |
| `timelock-controller` | 14 |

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
| `npm test` | **30 passed**, 1 skipped (Testnet E2E) |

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

Latest result: **52 passed**, 0 failed, across 7 suites:

| Suite | Coverage |
|---|---|
| `tests/app.test.js` | Health, signals, auth, issuer/oracle management, error paths, key comparison |
| `tests/rate-limit.test.js` | Quota enforcement, HTTP 429, headers, window reset, per-client isolation, shared store across instances, trusted-proxy behavior, `/health` exemption |
| `tests/rate-limit-store.test.js` | Memory store windows, Redis store keys/expiry, `TRUST_PROXY` parsing |
| `tests/horizon.test.js` | Horizon pagination/retry behavior |
| `tests/signals.test.js` | Signal normalization and the five-signal model |
| `tests/idempotency.test.js` | Replay, in-flight 409, 5xx retry, TTL expiry, invalid key |
| `tests/audit-log.test.js` | JSON record shape, sink failures, accepted/failed/rejected/replayed events |

### Rate limiter behavior

The API throttles every route except `/health`:

| Variable | Default |
|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` |
| `RATE_LIMIT_MAX` | `120` |
| `RATE_LIMIT_STORE` | `memory` (`memory` or `redis`) |
| `REDIS_URL` | — (required for `redis`) |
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
| `npm test` | **25 passed**, 5 suites |
| `npm run build` | Pass (Next.js 16.5.0, Turbopack) |

The suite covers the shared components plus the network guard
(`__tests__/network.test.ts`) and the CSP builder (`__tests__/csp.test.ts`).
`next build` also type-checks `src/proxy.ts`, which emits the CSP and nonce.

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
- `cargo audit` runs in CI; two advisories in `soroban-env-host`'s native-only
dependency tree are documented ignores in `.cargo/audit.toml`.
- The timelock controller is not deployed and the live admin migration has not
  been executed (no admin keys or Stellar CLI in the build environment).
