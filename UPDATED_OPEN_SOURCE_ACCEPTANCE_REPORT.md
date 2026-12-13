# Updated Open-Source Acceptance Report

**Date:** 2026-12-13
**Baseline reviewed:** `main@75bf206` (clean tree at the start)
**Supersedes:** `OPEN_SOURCE_ACCEPTANCE_REPORT.md` (2026-12-07 review of `fb1341f`)
**Reviewer role:** repository maintainer acting as an independent acceptance
reviewer. This is **not** a security audit.

**Verdict: Conditionally Ready for public review and contribution.**
**Not Ready for production or Mainnet.**

The verdict is unchanged. The reason is unchanged: the live admin is a single
key, the oracles are project-run, ABI v3 is not deployed, and no independent
audit exists. This pass closes the developer-ecosystem gap and fixes one false
API result. It does not remove the trust blockers.

---

## 1. What changed since the 2026-12-07 review

| Area | Change | Verification |
|---|---|---|
| Reference app A | `examples/lending-credit`: SDK-only lending policy example | 14 tests pass; live Testnet read executed |
| Reference app B | `examples/dao-governance`: SDK-only DAO voting policy example | 15 tests pass; live Testnet read executed |
| Backend correctness | `/v1/disputes` no longer reports `false` when the deployed method is missing; returns `disputeStatus:"unavailable"`, `disputed:null` | 2 new tests; container re-test |
| CI | `examples.yml` now runs all three examples as a matrix | Workflow file changed; not run (nothing pushed) |
| Docs | Function-name bug fixed; counts reconciled; Gate 8 updated; API semantics documented | Read-back of the edits |
| Repro checks | Frontend build, Docker image, read-only container API, 401 checks | Commands in `IMPLEMENTATION_COMPLETION_REPORT.md` |

The false-clear result matters. A consumer could have treated a missing
`dispute()` method as "no dispute" and acted on a score that the contract
cannot certify as clear. The API now reports the limitation instead.

---

## 2. Test counts (reconciled)

| Layer | Baseline 2026-12-13 | After this pass |
|---|---|---|
| Contracts | not run (no Rust toolchain) | not run |
| SDK | 37 passed, 1 skipped | 37 passed, 1 skipped |
| Backend | 117 passed | **120 passed** |
| Frontend | 38 passed / 7 suites | 38 passed / 7 suites |
| identity-verifier | 10 passed | 10 passed |
| lending-credit | did not exist | **14 passed** |
| dao-governance | did not exist | **15 passed** |

Older reports quote 30/31/33/80/91/117 in different places. Those were correct
for their dates but are now stale. The table above is the current count for the
JS layers. Contract counts cannot be re-run here.

---

## 3. Updated feature-to-evidence matrix

Maturity labels: **Implemented** (source) · **Local** (tests in this pass) ·
**CI** (workflow defined; no run for this commit) · **Testnet** (real recorded
transaction) · **Audited** (independent).

| Feature | Implementation | Local | Testnet | Verdict / limit |
|---|---|---|---|---|
| Soulbound mint / read / revoke / non-transfer | contract | not re-run | recorded 2026-12-03 | Implemented; deployed bytecode predates `transfer_admin` |
| Credential issue / verify / expiry / revoke | contract + SDK | not re-run in contract | recorded 2026-12-03 | Implemented; no issuer suspension or history |
| Reputation quorum / median / score | contract | not re-run in contract | 2-of-2, score 637 read live | Implemented; oracles not independent |
| Source ABI v3: version, dispute, dispute window, signal age, provenance | contract + SDK + API | tests pass | **not deployed**; methods return `MissingValue` | Source only |
| Cross-contract aggregator profile | contract + SDK | tests pass | profile read live | Implemented |
| Timelock controller | contract | tests in source | not deployed | Not applied |
| 2-of-3 admin migration | scripts | not run (no keys) | not applied | Live admin still 1 signer |
| Backend read API | Express | 120 tests; container 200s | reads live chain data | Works locally; no public URL |
| Backend write API auth | Express | 401 tests + container 401 | not exercised with real key | Implemented |
| Read-only backend mode | Express | container shows both capabilities false | n/a | Verified |
| Rate limiting / idempotency (memory) | backend | tests pass | n/a | Implemented |
| Rate limiting / idempotency (Redis) | backend | unit tests with injected client | not deployed | No Redis instance |
| SDK simulate / sign / submit / confirm | SDK | 37 tests | recorded 2026-12-03 | Implemented; gated E2E not run |
| Salted credential commitments | SDK | tests pass | contract does not enforce | Issuer-side only |
| Freighter connect / sign | app | mocked tests | manual 2026-12-03 | No real-extension run in this pass |
| Reference app A (lending) | examples | 14 tests | live read executed | Pass for integration example |
| Reference app B (DAO) | examples | 15 tests | live read executed | Pass for integration example |
| Independent audit | — | — | — | **Not performed** |

---

## 4. Findings added or changed

| ID | Sev. | Finding | Status |
|---|---|---|---|
| A-03 | High | Score gaming (governance heuristic, no decay) | Open; backend v3 reduces cheap grinding |
| A-08 | Medium | Unsalted commitments still accepted by the contract | Open; salted helper shipped |
| A-11 | Low | Freighter browser flow not proven with a real extension | Open; harness exists, no browser here |
| A-15 | High | `/v1/disputes` reported `false` for an unsupported method | **Fixed** 2026-12-13; tests + container evidence |
| A-16 | Medium | Two reference applications required by the program were missing | **Fixed** 2026-12-13; 29 new tests + live reads |
| A-17 | Medium | CI does not yet run for these commits | Open; needs authorization to push |
| A-18 | Medium | No public backend deployment | Open; needs Render account and secrets |

A-01 (single-key admin), A-02 (non-independent oracles), A-09 (TTL), A-12
(Testnet E2E blocked), A-13 (security workflow) and A-14 (release process)
retain their prior status.

---

## 5. Remaining blockers (unchanged priority)

1. Apply the 2-of-3 admin migration, then deploy the timelock. Needs the admin
   secret, three signer keys and explicit owner authorization.
2. Recruit at least three independent oracle operators and use 2-of-3. One
   operator is the admin today.
3. Rebuild and redeploy the contracts so source ABI v3 is live. Needs the Rust
   toolchain, Stellar CLI and a funded Testnet key. Preserve the old IDs and
   hashes.
4. Deploy the backend and Redis from `render.yaml`. Needs Render access and
   secrets. Do not put signing secrets in Vercel.
5. Commission an independent security audit.
6. Run the real Freighter flow in a browser with the extension; record the
   transaction receipt.
7. Push the changes so CI runs, then confirm all workflows are green.

---

## 6. Reviewer reproduction

The exact commands are in section 5 of
[`IMPLEMENTATION_COMPLETION_REPORT.md`](IMPLEMENTATION_COMPLETION_REPORT.md).
The short form:

```bash
(cd sdk && npm ci && npm run build && npm test)
(cd backend && npm ci && npm test)
(cd app && npm ci && npx jest && npm run build)
(cd examples/identity-verifier && npm ci && npm test)
(cd examples/lending-credit && npm ci && npm test)
(cd examples/dao-governance && npm ci && npm test)
./scripts/verify-testnet-evidence.sh
node sdk/scripts/verify-testnet-reads.mjs   # expect 8/11; 3 ABI gaps
```

Expected: every JS suite passes; the evidence script reports 4/4; the read
script reports the three known `MissingValue` methods. Those are limitations,
not test failures to hide.
