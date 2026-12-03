# Testing & Verification Matrix

This document distinguishes between **locally tested functionality** (unit/mocked tests) and **live Stellar Testnet verification**.

---

## 1. Local Automated Tests

| Workspace | Command | Scope & Mocking | Status |
|---|---|---|---|
| **Contracts (Rust)** | `cargo fmt --all -- --check` | Formatting across all 5 crates | Passed |
| **Contracts (Rust)** | `cargo clippy --workspace --all-targets -- -D warnings` | Static lints across all 5 crates | Passed |
| **Contracts (Rust)** | `cargo test --workspace` | 22 tests: unit tests + `contractimport!` cross-contract WASM E2E in `Soroban Env` (`mock_all_auths` + `set_auths(&[])` auth checks) | 22 passed |
| **Contracts (WASM)** | `stellar contract build` | Optimized `wasm32v1-none` release builds for all 4 contracts | 4/4 built |
| **Backend (Node)** | `cd backend && npm test` | 13 tests: signal math, Horizon mocks, `404`/`400`/`401` handling, security headers, and `429` rate limiting | 13 passed |
| **SDK (TypeScript)** | `cd sdk && npm run lint && npm run build && npm test` | ESLint, `tsc`, and 8 tests (type checks + mocked `SorobanRpc.Server` simulation/error parsing) | 8 passed |
| **Frontend (Next.js)** | `cd app && npm test && npm run build` | 4 component tests (`IdentityCard`) + Next.js `14.2.35` production build & type check | 4 passed / built |

---

## 2. Live Stellar Testnet Verification

- **CLI E2E:** Deployed all 4 WASMs to Testnet, initialized all 4 contracts, registered issuer & oracle, minted SBT, issued `KYC` and `StellarDeveloper` credentials, verified `KYC`, revoked `StellarDeveloper`, verified revocation, submitted reputation signals, and queried `identity-aggregator::profile` (`has_soulbound: true, credential_count: 1, reputation_score: 545`).
- **SDK Live Read:** Executed `IdentityAggregatorClient.profile("GAU4HJ2WWN3ZABV5DNB4VUL3G5Y7VNH45JIYJMGYFQEEYPP5IXG4A4OT")` against Testnet RPC, returning `{"hasSoulbound":true,"reputationScore":545,"credentialCount":1}`.
- **Not Yet Live-Tested:** Interactive browser Freighter signing flow in `app/` (tested via `next build` and unit tests; requires Freighter browser extension).
