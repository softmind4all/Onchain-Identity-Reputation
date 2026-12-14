# Security Review Package

**Date:** 2026-12-14
**Version under review:** current working tree on `main` (based on commit
`d4cd423`, plus the 2026-12-14 real-extension evidence and documentation
updates), Stellar Testnet only.
**Audit status:** **NOT independently audited.** This document is an internal
engineering security review package prepared for an external reviewer. No
independent reviewer has performed an audit. Do not describe the project as
audited.

Related documents: [`SECURITY.md`](SECURITY.md),
[`docs/security-audit-package.md`](docs/security-audit-package.md),
[`docs/privacy-threat-model.md`](docs/privacy-threat-model.md),
[`ORACLE_INDEPENDENCE_REPORT.md`](ORACLE_INDEPENDENCE_REPORT.md),
[`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md),
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

## 1. System architecture and trust boundaries

| Component | Location | Trust boundary |
|---|---|---|
| Soroban contracts | `contracts/soulbound-token`, `credential-registry`, `reputation-score`, `identity-aggregator`, `timelock-controller` | On-chain state and authorization. All writes public and permanent; all reads public. |
| TypeScript SDK | `sdk/` (`@stellar-identity/sdk`, `/browser`, `/commitment`) | Client-side transaction construction, simulation, signing; no secrets stored. Browser entry omits `KeypairSigner` and Node crypto. |
| Oracle backend | `backend/` | Holds `ORACLE_SECRET`, `ADMIN_SECRET`, API keys server-side; exposes `/v1` read API and API-key-gated write routes. |
| Reference frontend | `app/` (Next.js 16.5 / React 19) | Freighter wallet adapter; CSP nonce; network guard refuses Mainnet unless opted in. |
| External lending example | `examples/lending-credit` CLI + `web/` | SDK-only consumer; browser wallet signing via Freighter; read-only blockchain access; presentation verification off chain. |
| Deployment scripts | `scripts/`, `sdk/scripts/` | Operator tools; require environment secrets and never embed them. |

Data flow: Freighter signs wallet operations and SEP-53 messages in browser →
SDK simulates/reads Soroban RPC or submits signed transactions → contracts
enforce auth/state rules → backend oracle pipeline computes normalized signals
from Horizon and submits with evidence hash/nonce → integrators read via SDK or
backend `/v1` API.

## 2. Deployments

Two distinct Testnet deployments are relevant:

- **Deployment 3 (live hosted services):** admin is a 2-of-3 Stellar account at
  thresholds 2/2/2 with master weight 0; every protocol contract admin is the
  timelock contract (`CDDQPJV…`, 24-hour delay). Contract IDs in
  [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md). Hosted
  Vercel and Render services serve Deployment 3. The three admin signer keys
  were generated in the project workspace, so custody is **not independent**.
- **Deployment 4 (validation deployment):** fresh single-admin deployment
  (`GA6IVK…XYX`) from current source, used for lifecycle and external
  integration evidence in this pass. It is **not** governance-equivalent to
  Deployment 3 and hosted services do **not** point at it. Public IDs and
  transactions are recorded in [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md)
  and [`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json).

No Mainnet deployment exists.

## 3. Access control and authorization

| Action | Required authorization | Enforcement | Tests |
|---|---|---|---|
| `initialize` (all contracts) | configured admin `require_auth`, single-use | contract | contract tests |
| `transfer_admin` | current admin `require_auth` | contract | contract tests |
| Soulbound `mint` / `revoke` | admin | contract | contract tests, Testnet |
| Soulbound `begin_recovery(old,new)` | **admin AND new_owner** `require_auth` | contract | contract test; SDK auth-entry/handoff tests; Testnet D4 lifecycle + SDK rehearsal (`e3c7fe…`, `26e926…`) |
| `cancel_recovery` | old_owner or admin | contract | Testnet cancel tx |
| `complete_recovery` | admin, only after delay ≥ 1 h | contract | Testnet (early attempt rejected; tx `2f6536…` SUCCESS at ledger 6248983 after delay) |
| `set_recovery_delay` | admin, bounded 1 h–365 d | contract | contract tests |
| Credential `add_issuer` / `remove_issuer` | admin | contract | contract tests, Testnet |
| Credential `suspend_issuer` / `resume_issuer` | admin | contract | Testnet suspension/resume |
| Credential `issue` | whitelisted, non-suspended issuer; subject != issuer; type ≤ 64 bytes | contract | tests + Testnet |
| Credential `renew` | original issuer only, whitelisted, non-suspended, future expiry | contract | Tests + Testnet wrong-signer rejected |
| Credential `revoke` | original issuer or admin | contract | Testnet unauthorized borrower rejected |
| Reputation `add_oracle` / `remove_oracle` / config setters | admin | contract | Testnet borrower failed on chain (`a18b362b…`) |
| Reputation `submit_signals` | authorized, non-removed oracle; fresh subject; not disputed; monotonic nonce; unique evidence hash | contract | Tests + Testnet negative cases |
| Reputation `challenge` | subject/challenger auth (dispute opening) | contract | Testnet |
| Reputation `resolve_dispute*` | admin | contract | Testnet borrower failed on chain (`76f4718b…`) |
| Aggregator `update_contract` | admin | contract | contract tests |
| Timelock scheduling/execution | timelock admin/roles; delay enforced | contract | contract tests, Deployment 3 |

Authorization failures are covered at both simulation rejection and included
failed-transaction paths; hashes and statuses are in
[`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json).
Admin roles are enforced by contracts, not by UI visibility.

## 4. Reputation manipulation and replay protections

- Signals clamped to [0, 100]; score clamped to [0, 1000]; integer arithmetic
  uses checked/u64 bounds and safe saturation where applicable. Property tests
  cover score bounds, per-signal monotonicity and quorum non-increase.
- Median across fresh authorized oracle submissions; `min_oracles` quorum;
  stale submissions older than `max_signal_age` ignored. Fewer than quorum
  yields score 0 (ambiguous with a bad actor, so consumers must check
  `oracleCount`).
- Per-oracle nonce must increase; evidence hash uniqueness prevents replaying
  the same evidence; unauthorized submissions rejected; removing an oracle
  deletes its submissions.
- Credential registry binding caps credential signal using active credentials
  (`floor(100 * active / (active + 20))`), so a 100 credential signal cannot be
  claimed without registry state.
- Dispute freezes score to 0 and blocks submissions until admin resolution;
  correction records prior/new score, reason and evidence hash.
- **Residual risk:** both live oracles are project-controlled; majority
  collusion can set arbitrary in-range values; the contract cannot verify
  off-chain Horizon evidence truth. See `ORACLE_INDEPENDENCE_REPORT.md`.

## 5. Credential lifecycle, commitments and privacy

- Credential content hash is opaque 32 bytes on chain; documents and salts stay
  off chain. SDK implements salted, domain-separated commitments (`oir.v1`) and
  selective-disclosure commitments (`oir.sd.v1`).
- `credentialTypes` skips revoked but includes expired entries (expired records
  remain stored; `verify` is false and active count excludes them).
- Issuer suspension makes credentials verify false and excludes them from
  active count; resume restores them. Revocation deletes the record; events
  remain permanently (revocation is not erasure).
- Selective disclosure (`oir.sd.v1`): Merkle claim commitments, canonical JSON,
  per-claim salts, SEP-53 holder signature over verifier challenge, single-use
  in-memory challenge store, expiry, requirement evaluation, and live on-chain
  resolver checking validity/hash. **Limitations:** not zero-knowledge (reveals
  disclosed values and metadata), custom scheme not externally reviewed,
  in-memory store not shared across processes, verifier must call the resolver.
  See `SELECTIVE_DISCLOSURE_EVIDENCE.md` (including the qualitative comparison of SD-JWT VC, BBS+, AnonCreds and ZK options in section 2.1).
- Event scanning helpers (`discoverCredentialTypes`, `getAddressHistory`) are
  bounded by RPC rolling window (~10,000 ledgers observed on public Testnet);
  results are candidate recent activity, not full history.

## 6. Backend, API and secrets

- All write routes (`POST /signals/:address`, `/issuers`, `/oracles`, DELETE
  variants) require API keys (`ORACLE_API_KEY`, `ADMIN_API_KEY`) compared in
  constant time, with previous-key rotation window support. Writes sign with
  server-side `ORACLE_SECRET`/`ADMIN_SECRET`.
- Every route except `/health` is rate limited; in-memory or Redis-backed
  stores; `TRUST_PROXY` must explicitly name deployed proxies. Redis-backed
  shared idempotency (`SET NX PX`) prevents duplicate submissions across
  replicas; default in-process store is single-replica only.
- Input limits and validation; CORS disabled by default, exact origin allowlist,
  no wildcard, read methods only; error codes are stable and do not leak secret
  material.
- Evidence helper canonicalizes JSON and stores SHA-256 hash/URI; no raw PII is
  required in on-chain evidence.
- Structured JSON audit lines emit no secret material; `/metrics` has bounded
  labels and no addresses/keys/bodies. No metrics alerting integration beyond
  optional webhook hooks.
- TTL keeper simulates each read to get its ledger-key footprint and submits a
  signed `extendFootprintTtl` transaction (`TTL_KEEPER_EXTEND_TO`, default
  100,000 ledgers), sequentially with one signer. A simulated read cannot
  extend TTL. Live Deployment 4 rehearsal: 11/11 probes SUCCESS, 15 existing
  entries extended by +5,019 to +10,165 ledgers
  (`docs/evidence/deployment4-ttl-keeper-rehearsal.{json,txt}`). Keeper
  scheduling and live archival/restore are not rehearsed.
- Hosted backend remains read-only (`ADMIN_SECRET`/`ORACLE_SECRET` unset on
  Render) and serves Deployment 3.

## 7. Wallet and frontend transaction handling

- Browser uses `@stellar/freighter-api` adapter; network passphrase and
  network details are checked before signing; network guard refuses Mainnet
  unless explicitly opted in. CSP uses per-document nonce; frame-ancestors /
  `X-Frame-Options: DENY` verified in browser test.
- SDK prepares transactions with simulation/footprint/fees, requests signature,
  submits and polls until `SUCCESS`/`FAILED`. Errors throw; no false success.
- `app/src/lib/freighter.ts` implements both `signTransaction` and
  `signAuthEntry` (checking `signerAddress` matches the connected account); the
  main app exposes a three-step recovery handoff
  (`prepareBeginRecovery` → `signBeginRecoveryAuth` → `submitBeginRecovery`).
- SEP-53 sign-in challenge is issued and verified in the lending web example.
  The committed Playwright test uses a mocked Freighter `postMessage` bridge
  speaking API 6.0.1 with Node-side Stellar Keypair signing. In addition, on
  2026-12-14 the official Freighter/Varial 5.54.0 extension was loaded into a
  temporary Playwright Chromium profile and driven against the lending gateway
  configured for Deployment 4: connect/access grant, SEP-53 sign-in, on-chain
  policy evaluation and selective-disclosure signing/verification all
  completed. At the current deployment state the borrower address was rejected
  on the identity check (token recovered to the new owner) while credential,
  score, freshness, quorum and dispute checks passed; selective disclosure was
  accepted with only `kycLevel` and `country` revealed. Evidence:
  [`docs/evidence/deployment4-real-freighter-extension-flow.txt`](docs/evidence/deployment4-real-freighter-extension-flow.txt)
  and the `deployment4-real-freighter-*.png` screenshots. **Limitation:** the
  real-extension run used a temporary browser profile with an imported D4 key
  under `/tmp` (not committed) and did not automate the main app's recovery
  handoff or dispute workflow; a positive eligible verdict with the real
  extension was not recaptured after the D4 token recovery.
- Selective-disclosure pack input is client-side only; the browser demo clears
  the textarea before screenshots and does not send the pack to a server.

## 8. Secrets and dependency posture

- No secret keys, seed phrases or API keys are present in tracked files. A
  secret-like pattern scan over 324 tracked/untracked source and evidence files
  on 2026-12-14 found no Stellar secret keys (`S` + 55 base32 characters) or
  recorded `seed_phrase`/mnemonic/secret-key literal values; test/deployment
  secrets used in this pass lived under `/tmp` and were never copied into the
  repository. `.gitleaks.toml` configures history scanning.
- Runtime npm dependencies (`npm audit --omit=dev`) report 0 vulnerabilities
  across SDK, backend, app and examples. Full dev dependency trees include
  moderate Jest-transitive advisories (`glob` via Jest 29) with no high/critical
  finding; `npm audit --audit-level=high` gates pass. Rust host-only advisories
  are documented in `SECURITY_REVIEW.md`.
- WASM manifest is reproducible and checked in CI; Deployment 4 raw uploaded
  WASM hashes differ from remapped manifest hashes and are recorded separately
  rather than edited to match.

## 9. Internal review findings addressed in this pass

| Finding | Severity | Fix | Verification |
|---|---|---|---|
| TTL renewal previously used a simulated read (committed nothing) | High | SDK `extendTtl` simulates the read footprint and submits signed `extendFootprintTtl`; keeper runs probes sequentially with configurable `extendTo` | Unit tests (incl. sequential peak 1); live Deployment 4 rehearsal 11/11 SUCCESS, 15 entries +5,019 to +10,165 ledgers; no archival/restore drill |
| Reputation dispute controls were SDK/script-only in the reference app | Medium (UX/functional) | `DisputePanel` and dashboard handlers for `challenge`, `resolveDispute`, `resolveDisputeWithCorrection`; validation matching contract bounds | App helper/component tests; 9 suites/53 tests, lint/build and 4 Playwright smoke tests pass; real-extension dispute flow not automated |
| Backend reported suspended issuer credentials as `valid` | Medium | `issuer_suspended` status added and tested | Backend tests + SDK status reads |
| Event history lookback was too large / misleading relative to observed RPC window | Medium | Default 10,000 ledgers, cap 100,000, documented limitation | SDK tests + testnet discovery |
| SDK/UI recovery `beginRecovery` could not satisfy contract dual auth | High (UX/functional) | SDK signs new-owner auth entries (`Signer.signAuthEntry`; `beginRecovery` dual-signer; `prepareBeginRecovery`/`signBeginRecoveryAuth`/`submitBeginRecovery`); app `FreighterSigner.signAuthEntry` and three-step UI controls | SDK auth-entry tests + app adapter tests + real D4 all-in-one and handoff transactions (all SUCCESS, state restored); real-extension UI E2E still open |
| ESLint setup missing for app/web after `next lint` removal | Low | ESLint 10 flat config added; lint scripts wired | `npm run lint` passes; CI workflows updated |
| Selective disclosure absent (proposal only) | Medium | `oir.sd.v1` scheme, browser flow, tests and limitations documented | SDK tests, Testnet CLI/browser evidence; custom scheme still needs external review |

## 10. Known limitations / open risks

1. **No independent security audit** (contracts, backend, cryptography, UI).
2. Oracles are not independent operators; both keys project-controlled.
3. Deployment 4 single-admin; Deployment 3 signer custody is co-located in this
   workspace despite 2-of-3 thresholds. Timelock delay 24 h on D3.
4. SDK/UI dual-auth recovery is implemented and exercised on Testnet at the SDK
   API level (all-in-one and handoff); the app UI handoff and dispute controls
   are unit tested but not automated with the real browser extension, and on
   Deployment 3 the admin is the timelock contract so admin calls must be
   scheduled through the timelock.
5. Selective disclosure is custom, hash-based, not ZK; in-memory challenge store;
   not standardized reviewed format (SD-JWT/BBS+/ZK not evaluated in depth).
6. No Mainnet deployment; Testnet only.
7. Event scanning window limitation affects history/discovery; on-chain
   `credential_types` getter required for complete current type list.
8. TTL keeper extension was live-rehearsed on Deployment 4; keeper is not
   scheduled and a live archival/restore scenario has not been run.
9. Real Freighter extension E2E was run for the lending gateway (connect,
   SEP-53, on-chain reads, selective disclosure); still not automated with the
   real extension for the main app's recovery handoff or dispute workflow, and
   the positive eligible lending verdict is covered by earlier CLI/mocked
   evidence rather than the current real-extension run.
10. Hosted Vercel/Render services serve Deployment 3, not Deployment 4; no
    secrets were available to change them.
11. No npm publication of SDK; consumed from repository build.
12. Openzeppelin/third-party dependency review limited to audit tooling; no
    formal threat-model workshop or fuzzing campaign beyond property tests.

## 11. Test instructions

From repo root:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build-wasm.sh --check

cd sdk && npm ci && npm run lint && npm run build && npm run test:coverage -- --runInBand
cd ../backend && npm ci && npm test
cd ../app && npm ci && npm run lint && npm test && npm run test:coverage && npm run test:e2e
cd ../examples/lending-credit && npm ci && npm test
cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run test:e2e
cd ../../dao-governance && npm ci && npm test
cd ../identity-verifier && npm ci && npm test
```

Deployment 4 Testnet scripts:

```bash
# Requires temporary test secrets in env; never commit them.
cd sdk
ADMIN_SECRET=... ISSUER_SECRET=... ORACLE_A_SECRET=...
ORACLE_B_SECRET=... BORROWER_SECRET=... NEWOWNER_SECRET=...
node scripts/deployment4-lifecycle-evidence.mjs
# Recovery completion after delay:
ADMIN_SECRET=... OLD_OWNER=... node scripts/deployment4-complete-recovery.mjs
# SDK dual-auth recovery rehearsal (cancels each request; leaves state unchanged):
ADMIN_SECRET=... CURRENT_OWNER_SECRET=... DESTINATION_SECRET=... \
  node scripts/deployment4-sdk-dual-auth-recovery.mjs
```

Read-only live checks: `node sdk/scripts/verify-testnet-reads.mjs <subject>`,
`./scripts/verify-testnet-evidence.sh`, `./scripts/check-admin-posture.sh`.

Saved transcripts:

- [`docs/evidence/deployment4-contracts-verification.txt`](docs/evidence/deployment4-contracts-verification.txt)
- [`docs/evidence/deployment4-npm-verification.txt`](docs/evidence/deployment4-npm-verification.txt)
- [`docs/evidence/deployment4-examples-verification.txt`](docs/evidence/deployment4-examples-verification.txt)
- [`docs/evidence/deployment4-app-e2e.txt`](docs/evidence/deployment4-app-e2e.txt)
- [`docs/evidence/deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt)
- [`docs/evidence/deployment4-lending-cli.json`](docs/evidence/deployment4-lending-cli.json)
- [`docs/evidence/deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json)
- [`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json)
- [`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json)
- [`docs/evidence/deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt)
- [`docs/evidence/dual-auth-verification.txt`](docs/evidence/dual-auth-verification.txt)

## 12. Deliverable requested from an independent reviewer

Severity-ranked findings with reproduction steps, coverage statement, comparison
of deployed WASM hashes to source builds, review of contract authorization and
arithmetic, backend auth/rate-limits/idempotency, cryptographic assumptions of
`oir.sd.v1`/`oir.v1`, and UI/wallet signing behavior. Until such a report exists,
all claims remain internal engineering claims.
