# Final Acceptance Report — 2026-12-14

> **Latest pass (2026-12-14):** see [`ACCEPTANCE_READINESS_REPORT.md`](ACCEPTANCE_READINESS_REPORT.md) for the full five-objective status matrix, Deployment 4 validation evidence, external lending integration, selective disclosure and remaining blockers. The content below is historical (Deployment 2).
>
> **Later pass:** see [`ACCEPTANCE_UPGRADE_REPORT.md`](ACCEPTANCE_UPGRADE_REPORT.md)
> for the changes and verification after this report. It fixes a TTL-keeper
> defect, corrects the suspended-issuer API status, and adds the SDK README.
>
> **Deployment 3 (2026-12-14):** a fresh Testnet deployment from current source
> now exists with a 2-of-3 admin and the timelock as admin of every contract.
> The Deployment 2 status below is history. See
> [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

**Baseline:** live checks ran at `main` `85431d2ec16d24f740d9d5433e8766b1f5d6d708`.
This commit adds source-only contract methods for recovery, credential renewal
and issuer suspension, plus documentation. Those methods are **not deployed**;
the live deployment and its evidence still match `85431d2`.
**Network:** Stellar Testnet only. Nothing was deployed to Mainnet.
**Audit status:** **not audited.** No independent audit has been performed.
**How to read this report:** PASS means observed here with output, a live read or
a real transaction. PARTIAL means implemented and tested but a stated part is
missing. FAIL means observed to be wrong. BLOCKED means it needs an account, a
secret, a key, a third party or owner approval.

---

## 1. Public deployment (verified)

| Item | Value |
|---|---|
| Site | <https://onchain-identity-app.vercel.app> |
| Latest production deployment | `onchain-identity-obgthloog-w3-c7-g-five.vercel.app` (aliased, READY) |
| HTTP status | 200 over HTTPS |
| Contract IDs on `/` and `/verify` | the four Deployment 2 IDs below |
| Client bundle | contains the 120 s approval timeout |

Deployment 2 contract IDs, read from the served HTML and from the API:

| Contract | ID |
|---|---|
| soulbound-token | `CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5` |
| credential-registry | `CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH` |
| reputation-score (v3) | `CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU` |
| identity-aggregator | `CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME` |
| timelock-controller | not deployed |

**On the reported Deployment 1 mismatch:** the live site was checked in the
served HTML on both pages and serves Deployment 2, not Deployment 1. The
frontend build was redeployed on 2026-12-14 to remove doubt. No cause for a
Deployment 1 page was found in the current production deployment.

The public API is read-only and healthy:

- `GET /health` -> `{"status":"ok",...,"rateLimitStore":"redis","idempotencyStore":"redis","oracleSubmission":false}`
- `GET /v1/contracts` -> the four Deployment 2 IDs.

---

## 2. What this pass changed

| # | Change | Evidence |
|---|---|---|
| 1 | Checked and redeployed the live frontend against Deployment 2 | live HTML, deployment URL above |
| 2 | Verified the 120 s Freighter approval timeout on the live site | 10 s approval succeeded |
| 3 | Completed the two-account switch test | Account 2 `GCLF2K4P…UGZB`, Account 1 `GBWBTI…I3HQ` |
| 4 | Signed, confirmed and rejected transactions on the live site | tx `0a2d09cd…5052d0`; rejection message |
| 5 | Removed a duplicate commit from history (tree unchanged) | 108 -> 107 commits, same tree hash |
| 6 | Verified backend test count and corrected README | 122 tests |
| 7 | Prepared the SDK package and external install | 27-file tarball, three entry points load |
| 8 | Prepared the security-audit package | `docs/security-audit-package.md` |
| 9 | Added identity recovery, credential renewal and issuer suspension in source | `contracts/`, `sdk/`, `docs/identity-recovery.md`, `docs/credential-lifecycle.md` |

---

## 3. Contract checks (run on this commit)

| Check | Command | Observed |
|---|---|---|
| Format | `cargo fmt --all -- --check` | pass |
| Lint | `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| Unit tests | `cargo test --workspace` | 106 passed, 0 failed |
| Reproducible build | `./scripts/build-wasm.sh --check` | all 5 artifacts match the manifest |
| On-chain evidence | `./scripts/verify-testnet-evidence.sh` | all 4 contracts match the recorded Testnet evidence |

---

## 4. Freighter live run (all on the public site)

| # | Check | Observed |
|---|---|---|
| 1 | Connect | wallet connects; profile renders |
| 2 | Approval window | an approval delayed by 10 s still connects (the old 4 s limit would abort) |
| 3 | Wrong network | on Main Net: `Connected: … (PUBLIC)` and "Wrong network. Switch Freighter to Testnet and reconnect."; no dashboard |
| 4 | Switch back | Test Net connects and loads the profile |
| 5 | Account switch | Account 2 `GCLF2K4P7WP2L6F2XZWTK3YXNLCN3W6NMCELFVVSME32V7KDACZEUGZB` then Account 1 `GBWBTI…I3HQ`; the app follows the active account on reload and re-approval |
| 6 | Signed write | credential `FREIGHTER_TEST` for `GDNZ3X…`; tx `0a2d09cdac5f75f05eb3ff430108d58f10418ccc27914bbff1aa67a3505052d0`, ledger 6242519, SUCCESS; API reports `status: valid` |
| 7 | Rejected signature | cancel shows "Revoke credential: The user rejected this request."; no success |
| 8 | Earlier signed write | soulbound mint tx `22fe391dc53ef65f11dc2a0f739e9893ac551746138295c71285902a7c4b554b`, ledger 6241581 |

Explorer:
<https://stellar.expert/explorer/testnet/tx/0a2d09cdac5f75f05eb3ff430108d58f10418ccc27914bbff1aa67a3505052d0>

Screenshots: `docs/screenshots/freighter-*.png`.

Not verified in the UI: the dispute workflow (see item 12).

---

## 5. Test suites (run on this commit)

| Suite | Result |
|---|---|
| Contracts | 106 passed |
| SDK | 39 passed, 1 opt-in Testnet test skipped |
| Backend | 122 passed |
| Frontend unit | 38 passed |
| Frontend browser E2E | 4 passed |
| Examples | identity-verifier 10, lending-credit 14, dao-governance 15 |

---

## 6. CI workflow results (real)

All six workflows ran on the recovery and credential change, and all pass:

| Workflow | Commit | Result | Run |
|---|---|---|---|
| Contracts | `0bdf8f9` | success | [49252737109](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49252737109) |
| SDK | `66b548a` | success | [49253813382](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49253813382) |
| Backend | `66b548a` | success | [49253813297](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49253813297) |
| Frontend | `66b548a` | success | [49253813389](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49253813389) |
| Examples | `66b548a` | success | [49253813581](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49253813581) |
| Security audits | `66b548a` | success | [49253813380](https://github.com/softmind4all/Onchain-Identity-Reputation/actions/runs/49253813380) |

`66b548a` changes only SDK tests and docs relative to `0bdf8f9`, so the
Contracts run covers the same `contracts/` files. The first SDK run on
`0bdf8f9` failed on a coverage threshold; the added converter test fixed it.

A manual `workflow_dispatch` still returns HTTP 403 (`Resource not accessible
by integration`) because this token has no `actions:write`. This no longer
blocks coverage: a push to `main` ran five workflows, and Contracts ran on the
parent commit with the same contract files.

---

## 7. SDK release readiness (prepared, not published)

- Package: `@stellar-identity/sdk@0.1.0`.
- `npm pack` produces `stellar-identity-sdk-0.1.0.tgz` with 27 files
  (`dist/` and `package.json`).
- Installed in a clean folder; `@stellar-identity/sdk`, `/browser` and
  `/commitment` all load and export the expected clients.
- Not published: no npm token is available. The package has no README; add one
  before publishing if wanted.

---

## 8. Admin multisig and timelock (prepared, not executed)

The live admin is still one key (`GBWBTI…I3HQ`) with 0/0/0 thresholds. The
staged scripts and the timelock contract are tested in source. No ownership
change was made.

Required before execution: three distinct signer public keys, a funded admin
identity, a tested recovery path, and the owner's explicit approval. Runbook:
`docs/multisig-admin.md` and `docs/timelock-controller.md`.

---

## 9. Independent oracles (prepared, blocked)

`min_oracles` is 2. The two live oracles are both project-run, so the deployment
does not meet the independence rule. No operator identity was fabricated and no
independence is claimed. Onboarding process: `docs/oracle-operators.md`.

Required: three operators with separate keys and real operational control,
`add_oracle`, provenance records, removal of the admin from the oracle set, and
a published operator agreement.

---

## 10. Identity recovery and credential lifecycle (source done, deploy blocked)

Implemented in source with tests:

- `soulbound-token`: `begin_recovery`, `cancel_recovery`, `complete_recovery`,
  `recovery`, `recovery_delay`, `set_recovery_delay`. A 7-day public delay; the
  old owner can cancel; the token data moves unchanged.
- `credential-registry`: `renew`, `suspend_issuer`, `resume_issuer`,
  `is_suspended`. A suspended issuer's credentials verify as invalid and it
  cannot issue or renew.
- SDK: matching client methods.

Still blocked: Deployment 2 has the old bytecode. A redeploy and owner approval
are needed before the live site can use these methods. See
`docs/identity-recovery.md` and `docs/credential-lifecycle.md`.

---

## 11. Security audit (package prepared, not commissioned)

`docs/security-audit-package.md` indexes the scope, the baseline commit, the
deployed contracts, the reproduction commands and the known limitations. No
audit has been done. Every document must keep saying **not audited** until a
report exists.

---

## 12. Classification summary

| # | Area | Status | Basis |
|---|---|---|---|
| 1 | Live frontend on Deployment 2 | **PASS** | four D2 IDs on `/` and `/verify`; redeployed 2026-12-14 |
| 2 | Public API | **PASS** | `/health` ok; `/v1/contracts` shows D2 |
| 3 | Contracts source, tests, build | **PASS** | 106 tests; clippy/fmt; 5/5 wasm manifest; 4/4 evidence |
| 4 | Freighter connect and network guard | **PASS** | live run, wrong-network reject |
| 5 | Freighter account switch (two accounts) | **PASS** | Account 1 and Account 2 |
| 6 | Freighter approve window (120 s) | **PASS** | 10 s approval succeeded |
| 7 | Signed write, confirm, reject | **PASS** | tx `0a2d09cd…5052d0`; reject message |
| 8 | Test suites | **PASS** | 91 / 37 / 122 / 38 / 4 / 10+14+15 |
| 9 | All six workflows green on the final code | **PASS** | 5 on `66b548a`; Contracts on `0bdf8f9` with identical `contracts/` |
| 10 | SDK publish | **PARTIAL** | package and install verified; not published (no token) |
| 11 | 2-of-3 admin + timelock | **BLOCKED** | needs 3 signer keys and owner approval |
| 12 | Independent oracle quorum | **BLOCKED** | needs three independent operators |
| 13 | Dispute workflow in the UI | **PARTIAL** | contract and API verified; UI not run |
| 14 | Identity recovery, renewal, suspension | **PARTIAL** | implemented and tested in source; deploy blocked |
| 15 | Independent audit | **BLOCKED** | package prepared; not commissioned |
| 16 | Documentation reconciliation | **PASS** | README, blockers, live file and this report updated |
| 17 | Duplicate commit removed | **PASS** | 108 -> 107; tree unchanged |

**FAIL:** no item failed in this run.

---

## 13. Remaining external requirements

1. `actions:write` for ad-hoc workflow dispatch. Pushes to `main` already run
   the six workflows.
2. An npm token to publish `@stellar-identity/sdk@0.1.0`.
3. Three signer keys and owner approval for the 2-of-3 migration and timelock.
4. Three independent oracle operators with separate keys and provenance.
5. An independent Soroban and backend auditor.
6. Owner approval and a redeploy for the new recovery, renewal and suspension ABI.
7. A browser run of the dispute workflow for B-10.

---

## 14. Reproduce this report

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build-wasm.sh --check
./scripts/verify-testnet-evidence.sh

cd sdk && npm ci && npm test && npm run build && npm pack
cd ../backend && npm ci && npm test
cd ../app && npm ci && npm test && npm run build && npm run test:e2e
cd ../examples/identity-verifier && npm ci && npm test
cd ../lending-credit && npm ci && npm test
cd ../dao-governance && npm ci && npm test
```

Live checks: open the site, connect Freighter on Testnet, and check `/verify`.
API: `curl https://onchain-identity-oracle.onrender.com/health`.
