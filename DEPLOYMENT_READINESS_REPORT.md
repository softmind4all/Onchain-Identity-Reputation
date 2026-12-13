# Deployment Readiness Report

Date: 2026-12-12
Network: Stellar Testnet only
Scope: repository audit, local production verification, deployment preparation

This report separates what was **observed** from what is **prepared but not
deployed**. No public URL exists yet; see "Blockers".

## 1. Repository audit

| Item | Finding |
|---|---|
| Frontend | Next.js 16.5.0 (Turbopack), React 19, TypeScript 5.4, App Router, one route `/` |
| Package manager | npm with committed lockfiles in `app/`, `sdk/`, `backend/` |
| Backend | Express 4 ESM service, Node 20.9+, 11 source modules |
| Contracts | Five Rust Soroban contracts in `contracts/`; four are deployed to Testnet |
| SDK | TypeScript package built with `tsc` into `sdk/dist`; consumed by app and backend as `file:../sdk` |
| Database | None. All state is on chain |
| Redis | Optional. Used for rate limits and idempotency; `memory` default is single-instance only |
| Oracle workers | `backend/scripts/ttl-keeper.mjs` (scheduled), signal submission on `POST /signals/:address` |
| Auth | `x-api-key` on mutating endpoints, constant-time compare, optional previous key for rotation |
| CI/CD | 7 GitHub Actions workflows (contracts, sdk, backend, frontend, security, examples, testnet-e2e) |
| Deployment scripts | `scripts/deploy-testnet.sh`, `scripts/verify-testnet-evidence.sh`, `scripts/check-admin-posture.sh` |
| Docs | Extends existing `docs/`; canonical evidence in `TESTNET_DEPLOYMENT_EVIDENCE.md` |

Vercel can host the frontend and nothing else: the API is a long-running
process with shared state and signing keys. Details in
`DEPLOYMENT_ARCHITECTURE.md`.

## 2. Checks run (local, this pass)

> **Count note (2026-12-13):** the rows below are from 2026-12-12. Current
> counts are SDK 37 passed (+1 skipped), backend 120 passed / 13 suites and
> frontend 38 passed / 7 suites. See
> [`IMPLEMENTATION_COMPLETION_REPORT.md`](IMPLEMENTATION_COMPLETION_REPORT.md).

| Check | Result |
|---|---|
| `npm ci` in `sdk`, `app`, `backend` | pass |
| SDK build (`tsc`) | pass |
| `tsc --noEmit` in `app` | pass |
| `next build` with the four Testnet contract IDs | pass |
| `jest` in `app` | 31 tests, 6 suites, pass |
| `jest` in `backend` | 117 tests, 13 suites, pass |
| `jest` in `sdk` | 33 passed, 1 skipped (opt-in Testnet integration), pass |
| Playwright browser test against the production build | pass (page renders, CSP nonce present, no-wallet path shows an error) |
| Clean-clone Vercel install/build simulation (`app` root, SDK built outside it) | pass |
| Backend Docker image build and run | pass; `/health` reports healthy and `/v1/identity` returned live Testnet data |
| Secret scan of `app/.next/static` | no key material, no `S...` secret seed |
| Secret scan of git tree and `.env` history | no committed secret |

## 3. Live Testnet verification

`scripts/verify-testnet-evidence.sh`: all four contracts match the recorded
WASM hashes, creator and zero-error state.

`sdk/scripts/verify-testnet-reads.mjs` (new, read-only): 8 of 11 read calls
succeeded. `score`, `signals`, `oracles`, `min_oracles`, `submission_count`,
`profile`, `soulbound.has` and `credential_count` all return live values.
Observed score for the documented subject: **637**.

## 4. Findings that affect deployment

### F-01 Source is ahead of deployed bytecode (medium)

Confirmed against the live chain: `version()`, `dispute_window()` and
`max_signal_age()` on the deployed reputation contract fail with
`HostError: Error(WasmVm, MissingValue)`. The deployed v3 quorum bytecode
predates these ABI methods.

Effect: the frontend is unaffected (it calls `score` and `signals` only). The
backend `/v1/reputation` and `/v1/oracles` endpoints would return 500.

Action taken: `backend/src/protocol-reader.js` now treats a missing ABI method
as `null` instead of failing the endpoint, and rethrows every other error.
Response fields `maxSignalAgeSeconds` and `contractVersion` are `null` until
the contract is redeployed. No contract was redeployed and no state changed.

### F-02 Admin is a single key (high, known)

The Testnet admin `GB3OAGVM…MQINDY` has one signer, thresholds 0/0/0. One of
the two reputation oracles is the admin address. This was already recorded in
`TESTNET_DEPLOYMENT_EVIDENCE.md`; it is unchanged.

### F-03 In-memory defaults (medium)

Default `RATE_LIMIT_STORE=memory` and `IDEMPOTENCY_STORE=memory` are correct
for one instance only. Production must set both to `redis`; `render.yaml` does
this, and the service refuses to start if Redis is unreachable.

### F-04 SDK is a local path dependency (low)

`app/package.json` and `backend/package.json` use `file:../sdk`, and `sdk/dist`
is not committed. Vercel needs "include files outside root" plus an explicit
SDK build step. Both are documented and were reproduced in a clean clone.

### F-05 No wallet test without the extension (low)

Freighter signing paths cannot be exercised headlessly. The app's unit tests
mock the bridge; the browser test covers only the no-wallet path.

### F-06 Deployment evidence is from 2026-12-03 (informational)

No new Testnet transaction was submitted during this pass. Every hash in
`TESTNET_DEPLOYMENT_EVIDENCE.md` is unchanged and re-verified.

## 5. Changes made in this pass

- `backend/src/protocol-reader.js`: ABI-tolerant optional reads (F-01).
- `sdk/scripts/verify-testnet-reads.mjs`: read-only live verification script.
- `backend/Dockerfile`, `.dockerignore`: backend image, built and run locally.
- `render.yaml`: prepared Blueprint for the API and Redis (not applied).
- `app/src/components/DeploymentInfo.tsx`, `app/src/app/page.tsx`: public
  panel with network, RPC and explorer-linked contract addresses.
- `.env.example` and the deployment documents in this directory.

No frontend feature was removed or rebuilt. No contract was redeployed.

## 5b. Deployment result (2026-12-12)

| Item | Result |
|---|---|
| Frontend production URL | <https://onchain-identity-app.vercel.app> |
| Vercel project | `onchain-identity-app`, Root Directory `app`, custom install command |
| Build on Vercel | succeeded; route `/` dynamic, proxy active |
| Live checks | 200 over HTTPS, CSP nonce, HSTS, 13/13 assets, 0 console errors, mobile 375 px without overflow, missing-wallet path shows an error |
| Secret scan of live bundles | clean |
| Screenshots | `docs/screenshots/live-desktop.png`, `docs/screenshots/live-mobile.png` |
| Git auto-deploy | **not connected**: the deploy token has no access to the GitHub repository; the owner must run `vercel git connect` |
| Backend | not deployed |

Wallet signing, credential issuance and a confirmed Testnet transaction were
not exercised on the live site; they need a browser with Freighter.

## 6. Blockers that need the user

1. **Git connection for Vercel** — the CLI deploy works, but the project is
   not linked to GitHub, so pushes do not deploy. Run `vercel git connect`
   from the repository root with an account that can see the repository.
2. **Backend hosting account** — Render (or another host) must be connected to
   the repository. Secrets (`ORACLE_SECRET`, `ADMIN_SECRET`, `KEEPER_SECRET`)
   cannot be invented: the user must supply Testnet keys or accept a read-only
   API with `STELLAR_SOURCE_ACCOUNT` only.
3. **Git push** — the changes are committed locally only. Pushing is your
   decision.

## 7. Not claimed

- No Freighter signature was produced or verified in a real browser.
- No Testnet transaction was submitted from the deployed site.
- No contract was redeployed, so F-01 remains.
- No security audit was performed; this is a readiness review.
