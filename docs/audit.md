# Engineering Audit — Onchain Identity & Reputation

**Audit date:** 2026-12-03
**Scope:** all four Soroban contracts, TypeScript SDK, oracle backend, Next.js
frontend, tests, CI, and Testnet deployment.
**Method:** repository inspection, local build/test/format/lint execution,
security review of authorization, storage, scoring, and data flow, then a live
Testnet workflow run.

This is an internal engineering audit. It is **not** an independent security
audit.

> **Historical snapshot.** The counts and status in this document describe the
> state on 2026-12-03. Current test counts, live state and outstanding work are
> tracked in [`SECURITY_REVIEW.md`](../SECURITY_REVIEW.md),
> [`TESTING.md`](../TESTING.md) and [`PRODUCTION_READINESS.md`](../PRODUCTION_READINESS.md).
> Do not cite this file for the current baseline.

---

## 1. Executive summary

The repository began as a scaffold: contracts compiled only after dependency
fixes, the SDK/backend/frontend were largely stubs, and no Testnet evidence
existed. After this audit the full identity-to-reputation workflow executes on
Stellar Testnet:

`mint soulbound identity → issue credential → verify credential → submit
reputation signals → aggregate profile → revoke credential → revoke identity`

The single-oracle lifecycle produced a profile with `hasSoulbound: true`,
`credentialCount: 1`, and `reputationScore: 662`, then `false`/`0` after
revocation. After the quorum upgrade, the same subject returns the 2-of-2
median score `637` with `hasSoulbound: false` and `credentialCount: 0`. Contract
IDs and transaction hashes are in
[`docs/testnet-deployment.md`](./testnet-deployment.md).

The project is **functional on Testnet but not production-ready**. The largest
remaining risks are the trusted-oracle model, single-key admin control, absence
of an independent audit, and the lack of a contract upgrade/migration strategy.

---

## 2. What was implemented, incomplete, or broken at the start

| Area | Initial state | Final state |
|---|---|---|
| Contracts | Four contracts with panics, no TTL, stub aggregator, no cross-contract calls | 39 tests, aggregation cross-calls, TTL, auth, issuer/oracle lifecycle |
| Build | `testutils` enabled for production; dependency resolution incompatible | Exact SDK/macro pins, `testutils` dev-only, `wasm32v1-none` builds |
| Scoring | Formula present; no explicit clamp; expiry test failed | Clamped [0,1000]; expiry semantics tested; 5 signals wired |
| SDK | Stubs throwing `not implemented` | Simulation, signing, submission, confirmation, typed parsing |
| Backend | 3 signals, wrong account age, 200-tx cap, no writes/auth | 5 signals, first-tx age, pagination, API keys, oracle/admin writes |
| Frontend | Disabled "coming soon" button | Freighter connect/restore, profile, registration, issuance, verification, revocation |
| Tests | 4 contract + 3 SDK + 8 backend + 4 frontend | 39 contract + 11 SDK (+1 Testnet) + 21 backend + 10 frontend |
| Deployment | None | Four Testnet contracts, initialized, full workflow verified |

---

## 3. Findings

Severity uses Critical / High / Medium / Low / Informational.

### C-1 — Contract initialization could be front-run

- **Area:** all four contracts
- **Issue:** `initialize` wrote the admin without requiring authorization. An
  attacker could initialize a freshly deployed contract first and seize admin.
- **Fix:** `admin.require_auth()` in every `initialize`; initialization remains
  single-use. Operational rule: deploy and initialize in the same transaction.
- **Status:** Fixed. Verified by contract tests and live Testnet initialization.
- **Residual:** a deployer that deploys and initializes in separate transactions
  is still exposed to front-running; the safe pattern must be enforced in
  deployment scripts.

### H-1 — No Soroban TTL management

- **Area:** all contracts
- **Issue:** persistent entries and instance storage were never extended. Live
  identities, credentials, or scores could be archived and silently disappear
  from reads or reset to defaults.
- **Fix:** every read/write bumps instance or persistent TTL with a 100-ledger
  threshold and 100,000-ledger extension. SDK surfaces a clear error when RPC
  reports a restore requirement.
- **Status:** Fixed.
- **Residual:** the policy is fixed in code; there is no admin-tunable TTL or
  automated keeper. An idle contract can still archive if nobody touches it.

### H-2 — Any whitelisted issuer could overwrite another issuer's credential

- **Area:** credential-registry
- **Issue:** credentials are keyed by `(subject, type)`, and `issue` wrote
  unconditionally. A second whitelisted issuer could replace the original
  issuer's credential and provenance.
- **Fix:** an existing credential can only be updated by the issuer that created
  it; a different issuer gets `credential already issued by another issuer`.
- **Status:** Fixed. Tested.
- **Residual:** the original issuer can still replace its own credential; this
  is intended, but revocation/audit history is not preserved.

### H-3 — Self-issued credentials were accepted

- **Area:** credential-registry
- **Issue:** a whitelisted issuer could issue a credential to itself, producing
  trivial sybil signals.
- **Fix:** `issuer == subject` is rejected.
- **Status:** Fixed. Tested.

### H-4 — A single trusted oracle can set arbitrary reputation signals

- **Area:** reputation-score
- **Issue:** any admin-whitelisted oracle could submit any values for any subject.
  There was no quorum, median, per-oracle weighting, or challenge window.
- **Mitigation implemented:** per-oracle submissions, a configurable minimum
  quorum, median aggregation across authorized oracles, oracle/subject cleanup,
  `require_auth`, [0,100] input clamping, [0,1000] output clamping, and events.
  Testnet ran a 2-of-2 quorum with an outlier: tx-volume median 90, score 637.
- **Status:** Mitigated in code; live Testnet default is still two oracles and
  the admin must keep `min_oracles` at 2 or more in production.
- **Residual:** a compromised majority can move the median; there is no dispute
  window or per-oracle reputation weighting yet.

### M-1 — Expired credentials were counted as active

- **Area:** credential-registry / identity-aggregator
- **Issue:** `credential_count` returned the number of stored credential types,
  including expired credentials, while `verify` correctly treated them invalid.
  The aggregated profile could claim active credentials that were expired.
- **Fix:** `credential_count` now iterates stored types and counts only
  non-expired credentials. Tested by advancing ledger time.
- **Status:** Fixed. Credential registry redeployed on Testnet as v2 and the
  aggregator rotated to it.

### M-2 — Content hash and credential type were not validated

- **Area:** credential-registry
- **Issue:** empty types and arbitrary-length content hashes were accepted,
  weakening the credential commitment.
- **Fix:** empty credential types rejected; content hash must be exactly 32 bytes.
- **Status:** Fixed. Tested.

### M-3 — Expiry test was wrong, masking an invalid credential

- **Area:** credential-registry
- **Issue:** the test issued `expires_at = 1` at ledger timestamp 0 and asserted
  the credential was invalid. It was actually valid, so the test failed.
- **Fix:** issue with a future expiry, advance ledger time, then assert
  `verify == false` and active count 0. `issue` now rejects expiry in the past.
- **Status:** Fixed.

### M-4 — SDK was non-functional

- **Area:** SDK
- **Issue:** every client method threw `not implemented`; there was no
  simulation, signing, submission, confirmation, or typed parsing.
- **Fix:** real `SorobanContractClient` using `simulateTransaction`,
  `prepareTransaction`, signer abstraction, `sendTransaction`, and bounded
  confirmation polling. `KeypairSigner` for services; Freighter adapter for the
  browser. Snake_case contract values are converted to camelCase SDK types.
- **Status:** Fixed. 11 unit tests plus a live Testnet integration test.

### M-5 — SDK/RPC version could not parse current Testnet transaction meta

- **Area:** SDK
- **Issue:** `@stellar/stellar-sdk` 12.3.0 failed with `Bad union switch: 4`
  after a transaction was accepted by Testnet. The SDK could submit but not
  confirm.
- **Fix:** upgraded to `@stellar/stellar-sdk` 17.5.0 and adapted to the `rpc`
  namespace. Jest transpiles the SDK's ESM-only dependencies with Babel so the
  real packages are tested.
- **Status:** Fixed. Confirmed by the Testnet workflow.

### M-6 — Backend account age used the wrong timestamp

- **Area:** backend oracle
- **Issue:** account age was computed from `last_modified_time`, which resets on
  activity and is not account creation.
- **Fix:** fetch the first transaction's `created_at` (`order=asc&limit=1`) and
  compute age from it; zero when there is no transaction.
- **Status:** Fixed. Tested.

### M-7 — Backend computed only 3 of 5 signals and truncated history

- **Area:** backend oracle
- **Issue:** only tx volume, account age, and DeFi were computed; credential
  count and governance votes were absent. Transactions were capped at 200 while
  the scoring cap was 500, making the maximum tx signal unreachable.
- **Fix:** credential count reads the credential registry; governance is a
  documented `manage_data` prefix proxy; transactions paginate to 500. All five
  signals are returned and submitted.
- **Status:** Fixed. Tested. Governance remains a heuristic, not a canonical
  index.

### M-8 — Oracle submission and issuer management were unauthenticated and absent

- **Area:** backend
- **Issue:** only a read-only `GET /signals` existed; there was no write path and
  no issuer management. Adding one without auth would expose privileged actions.
- **Fix:** `POST /signals/:address` requires `ORACLE_API_KEY` and signs with
  `ORACLE_SECRET`; issuer/oracle add/remove require `ADMIN_API_KEY` and
  `ADMIN_SECRET`. All transactions are confirmed before returning.
- **Status:** Fixed. Tested (401/201/502 paths).

### M-9 — Next 14.2.3 was vulnerable and could not parse the SDK

- **Area:** frontend
- **Issue:** npm flagged Next 14.2.3 with a security advisory, and its loader
  could not parse the private class fields in the upgraded Stellar SDK.
- **Fix:** upgraded to patched Next 14.2.35; the production build now passes.
- **Status:** Fixed.

### L-1 — Shared constants and error codes are unused

- **Area:** contracts
- **Issue:** `contracts/shared` is not a workspace crate; contracts duplicate
  literal error strings and constants.
- **Status:** Open. No correctness impact, but it is a consistency/dead-code
  issue. Either wire it in or remove it.

### L-2 — Documentation overstated implementation

- **Area:** docs
- **Issue:** README/CONTRIBUTING described scaffolding and TODOs; architecture
  described stubs as if they were complete in places, and referenced a missing
  `docs/cross-contract-calls.md`.
- **Fix:** README, architecture, and this audit now describe the implemented
  state and residual risks; Testnet evidence is recorded.
- **Status:** Fixed.

### L-3 — Missing license and code of conduct

- **Area:** repository
- **Issue:** README claimed MIT but no LICENSE existed; CONTRIBUTING referenced a
  missing CODE_OF_CONDUCT.md.
- **Fix:** added MIT LICENSE and Contributor Covenant code of conduct.
- **Status:** Fixed.

### I-1 — No independent audit and no Mainnet

- **Area:** project
- **Status:** Open. No claim of independent audit is made. No Mainnet deployment
  was performed or is recommended yet.

---

## 4. Scoring review

Weights (basis points): credentials 300, tx volume 250, account age 150,
governance 150, DeFi 150. Sum = 1000.

```text
weighted = tx*250 + creds*300 + gov*150 + age*150 + defi*150
score    = min(weighted / 100, 1000)
```

Each input is clamped to [0,100] before storage, so the maximum is exactly 1000
and the minimum is 0. Integer division truncates; this is documented behavior.
The pre-quorum Testnet run used `(100,100,0,50,25)` and produced 662, matching
the formula. The quorum run used tx-volume 100 and 80 from two oracles; the
median was 90 and the score 637.

Normalization in the backend: tx / 500, credentials / 100, governance / 100,
age / 730 days, DeFi / 200, each rounded and capped at 100. The credential and
governance caps are product choices, not chain-level limits.

Each oracle's latest submission is stored separately. The aggregate is the median
of each signal across the authorized oracle set, subject to `min_oracles`.
Duplicate submissions by the same oracle replace that oracle's previous values,
rather than adding twice, and removing an oracle deletes its submissions.
Soroban authorization prevents replay of a signed invocation.

---

## 5. Test and CI results

| Check | Result |
|---|---|
| `cargo fmt --all -- --check` | Pass |
| `cargo clippy --workspace --all-targets -- -D warnings` | Pass |
| `cargo test --workspace` | 39 passed, 0 failed |
| `stellar contract build` | 4 optimized WASMs, all exports present |
| SDK `npm run build` | Pass |
| SDK `npm test` | 11 passed, 1 Testnet test skipped by default |
| SDK Testnet integration | 1 passed when enabled |
| Backend `npm test` | 21 passed |
| Frontend `npm test` | 10 passed |
| Frontend `npm run build` | Pass |
| GitHub Actions | Contracts passed on `68f1d11`; SDK/backend/frontend passed on `b264788`. The ops/docs commit did not retrigger Contracts because no contract paths changed. |

The CI workflows mirror the local commands. Contracts passed remotely on
`68f1d11`. SDK, backend, and frontend passed remotely on `b264788`; the
docs/ops-only commit did not retrigger Contracts because no contract paths
changed, and contract code is unchanged since its last run.
The ops scripts were also exercised on Testnet: a throwaway 2-of-3 admin was
created (thresholds 2/2/2, master weight 0), a 2-signer transaction was accepted,
and `scripts/deploy-testnet.sh` deployed and initialized a fresh four-contract
stack using that multisig admin as the initialization source.

The frontend build
passes, but the browser bundle still includes Node-only keypair code; a
browser-only SDK entry point is a follow-up.

---

## 6. Production readiness

**Assessment: not production-ready.**

Functional on Testnet: yes. Secure enough for a reviewed Testnet pilot: partially.
Ready for Mainnet value: no.

Blocking items:

1. Independent security audit, including the oracle and admin trust model.
2. Live 2-of-3 multisig admin migration and a timelock; the runbook exists,
   but the live Testnet admin is still a single key.
3. Quorum is implemented but live Testnet uses two oracles operated here; add
   independent operators, per-oracle provenance, and a dispute window.
4. Contract upgrade/migration strategy.
5. Privacy review for DID URIs, credential types, and correlation.
6. Rate limiting, observability, idempotency, and key management for the backend.
7. Remote CI execution and load/gas benchmarks.
8. Remove or wire in the unused shared constants/errors crate.

---

## 7. Prioritized next actions

1. **External audit + admin hardening** — execute the 2-of-3 multisig runbook,
   add a timelock, and keep deploy+initialize fail-fast.
2. **Oracle decentralization** — add independent operators and a dispute
   window around the implemented median/quorum.
3. **Upgrade and migration plan** — explicit versioning, state migration, and
   admin-controlled upgrade process where appropriate.
4. **Privacy** — ZK proof hook and a review of what is leaked by credential
   types, timestamps, and DID URIs.
5. **Backend production hardening** — rate limits, structured logs, metrics,
   retries/idempotency, secret manager, canonical governance indexer.
6. **Frontend hardening** — role-aware UI, network guard, transaction recovery,
   and a browser-only SDK entry point without Node crypto.
7. **Remote CI + benchmarks** — run all workflows on GitHub, add gas/size
   budgets and a load test.
8. **Cleanup** — use or remove `contracts/shared`, add deployment scripts, and
   refresh dependency pins on a schedule.
