# Acceptance Upgrade Report — 2026-12-14

**Baseline:** `main` `b200e07` plus the changes in this commit.
**Network:** Stellar Testnet only. No Mainnet action.
**Audit status:** **not audited.**
**Evidence:** [`docs/evidence/upgrade-2026-12-14.txt`](docs/evidence/upgrade-2026-12-14.txt).

This pass does not repeat claims from earlier reports. It records what was run
now, what was fixed, and what still needs a key, an account or a third party.
No deployment, transaction hash or test result in this report is invented.

## 0. Update — Deployment 3 created on 2026-12-14

After the first part of this pass, a fresh Testnet deployment was created from
the current source, because the old admin secret is not available.

- New 2-of-3 admin: `GBRHEIC…236W`, three weight-1 signers, master weight 0,
  thresholds 2/2/2.
- Five contracts deployed: four protocol contracts plus the timelock.
- The timelock holds the admin of all four protocol contracts, with a 24-hour
  delay.
- Quorum 2 with two project-run oracles; a real oracle submission produced
  score 310.
- SDK reads: 11/11. Evidence script: 5/5 contracts. Local backend `/v1` reads
  returned the new deployment data. The app production build passes with the
  new IDs.

Full IDs, hashes and transaction hashes are in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

**The public Vercel site and Render API serve Deployment 3 since 2026-12-14.**
The owner supplied Vercel and Render tokens; the four contract IDs and
`STELLAR_SOURCE_ACCOUNT` were changed through their APIs, both services were
redeployed, and the result was read back from the live endpoints. Transcript:
[`docs/evidence/production-env-switch-2026-12-14.txt`](docs/evidence/production-env-switch-2026-12-14.txt).
`ADMIN_SECRET` and `ORACLE_SECRET` stay unset, so the write paths remain off.
The three signer keys were generated in this workspace, so custody is not yet
independent; move and rotate them before treating the governance as
decentralized.

## 1. What changed

| # | Change | Why it matters | Verification |
|---|---|---|---|
| 1 | TTL keeper now sends one signed transaction per probe instead of a simulated read | A Soroban simulation commits nothing, so the old keeper extended no TTL. This was a real defect in the "reliable TTL renewal" requirement. | New keeper tests; new SDK `extendTtl` methods on all four clients |
| 2 | Credentials API reports `issuer_suspended` separately | A suspended issuer's credential verifies as invalid on chain, but the API called it `valid` | API tests for suspended and unknown issuer state |
| 3 | Added `sdk/README.md` | The npm package had no consumer documentation | `npm pack --dry-run`: 28 files, README included |
| 4 | Added this report and a raw evidence transcript | Reviewers can check each result | Commands in the transcript |

## 2. Checks run in this pass

| Check | Result |
|---|---|
| `cargo fmt --check`, `cargo clippy -D warnings` | pass |
| `cargo test --workspace` | 106 passed, 0 failed |
| `./scripts/build-wasm.sh --check` | 5/5 artifacts match the manifest |
| `cd sdk && npm run lint && npm run build && npm test` | pass; 39 passed, 1 skipped |
| `cd backend && npm test` | 125 passed |
| `cd app && npm test` | 38 passed |
| `cd app && npm run test:e2e` | 4 passed |
| `node backend/bench/load.mjs --requests 2000 --concurrency 50` | 4314 req/s, p99 38.9 ms (health endpoint only) |
| `./scripts/verify-testnet-evidence.sh` | all 4 live contracts match recorded wasm hashes |
| `./scripts/check-admin-posture.sh` | live admin has 1 signer and 0/0/0 thresholds |
| SDK Testnet read script | 11/11 calls succeeded against Deployment 2 |
| Live site and API | site HTTP 200; API `/health` ok, Redis stores active |

## 3. CI for this change

Commit `9e16dd7` on `main` triggered five workflows. All completed with
`success`:

| Workflow | Run |
|---|---|
| SDK | [49298901016](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49298901016) |
| Backend | [49298901031](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49298901031) |
| Frontend | [49298900994](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49298900994) |
| Examples | [49298901011](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49298901011) |
| Security audits | [49298901179](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49298901179) |

Contracts did not trigger because no file under `contracts/**` changed in this
commit. The contract suite was run locally: 106 passed.

## 4. Requirement status

| # | Requirement | Status | Basis |
|---|---|---|---|
| 1 | 2-of-3 admin and timelock | **PASS on Deployment 3** | Live 2-of-3 admin (3 signers, 2/2/2, master weight 0) and a deployed timelock holding all four contract admins. Signer custody is still in one workspace, so independence is not claimed. Deployment 2 is unchanged. |
| 2 | Decentralized oracles, anti-manipulation | **PARTIAL** | Median quorum, freshness, disputes and provenance are implemented and tested. Both live oracles are project-run, so independence is not achieved. No false decentralization claim is made. |
| 3 | Credential privacy, expiry, revocation, TTL | **MOSTLY** | Commitments keep documents off chain; expiry and revocation are enforced. The TTL keeper defect is fixed. Live bytecode still lacks renewal and issuer suspension. |
| 4 | Deployed contracts match source | **PASS on Deployment 3** | Deployment 3 was built from current source; `is_suspended` and `recovery` work. The hosted services named Deployment 2 until 2026-12-14 and now serve Deployment 3. Deployment 2 still has drift and is no longer used by the hosted services. |
| 5 | Backend security and authenticated writes | **PASS** | API keys with rotation, constant-time compare, rate limiting, idempotency, audit log, limits and Redis-backed shared state; 125 tests. |
| 6 | Freighter and frontend E2E | **PARTIAL** | Browser E2E passes for the no-wallet and public-read paths. The earlier real-extension run is documented with screenshots, but this pass did not drive the extension. |
| 7 | SDK tests, package, docs | **PARTIAL** | Tests, lint, build, pack and README are done. Not published: no npm token. |
| 8 | Security, adversarial, load, recovery tests | **PARTIAL** | 106 contract tests include unauthorized-call and recovery cases; 125 backend tests; load baseline recorded. No independent audit, and no live archival/restore rehearsal. |
| 9 | Keep existing features and CI green | **PASS (local)** | All local suites pass. CI results for this commit are not claimed here. |
| 10 | Deployment docs, screenshots, hashes, reports | **PARTIAL** | Deployment 3 IDs, wasm hashes and transaction hashes are recorded; docs and config are updated. New UI screenshots were not taken. The hosted site now serves Deployment 3; the served HTML carries the four new IDs. |

## 5. Still blocked outside this workspace

1. Current admin secret or two of three migrated signers, plus owner approval, to
   deploy the current ABI and move the live admin to 2-of-3 and the timelock.
2. Three independent oracle operators with separate custody and provenance.
3. An npm token to publish `@stellar-identity/sdk`.
4. An independent Soroban and backend auditor.
5. Vercel and Render dashboard access to repoint services after any redeploy.
6. A browser profile with the real Freighter extension for another automated
   signed-write run, and a completed dispute-workflow UI check.

These are operational or third-party steps. They must not be marked complete
until the corresponding on-chain or published artifact exists.
