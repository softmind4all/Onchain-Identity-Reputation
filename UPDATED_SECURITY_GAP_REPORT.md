# Updated Security Gap Report

**Date:** 2026-12-13
**Scope:** backend read API, SDK integration examples, dependency posture,
privacy handling, and the deployed Testnet trust model.
**Not in scope:** a formal independent security audit. **No independent audit
has been performed.** A green test suite is not an audit.

---

## 1. Scans and checks run in this pass

| Check | Command | Result |
|---|---|---|
| Runtime npm audit (SDK) | `cd sdk && npm audit --omit=dev` | 0 vulnerabilities |
| Runtime npm audit (backend) | `cd backend && npm audit --omit=dev` | 0 vulnerabilities |
| Runtime npm audit (frontend) | `cd app && npm audit --omit=dev` | 0 vulnerabilities |
| High-severity npm audit | `npm audit --audit-level=high` in all three | pass |
| Backend tests | `cd backend && npm test` | 120 passed |
| Live read checks | `node sdk/scripts/verify-testnet-reads.mjs` | 8/11; 3 known ABI gaps |
| Contract evidence | `scripts/verify-testnet-evidence.sh` | 4/4 WASM hashes match |
| Container API auth | `POST /signals` with no key / wrong key | 401 / 401 |
| Container input validation | malformed address routes | 400 |
| Container read-only mode | no signing secrets | `oracleSubmission:false` |
| Gitleaks | not installed here | **not run locally**; CI workflow runs it |
| `cargo audit` | no Rust toolchain here | **not run locally**; CI workflow runs it |
| Static analysis | TypeScript build type-checks the frontend | pass |

The security workflow (`.github/workflows/security.yml`) runs `cargo audit`,
`npm audit --audit-level=high`, gitleaks and dependency review. It has **not
run on these changes** because nothing was pushed.

---

## 2. Fixed in this pass

### 2.1 False "clear" dispute status (High)

`GET /v1/disputes/:address` and `GET /v1/reputation/:address` reported
`disputed: false` on the deployed contract whose bytecode has no `dispute()`
method. A consumer could treat "the contract cannot answer" as "no dispute is
open" and act on the score.

Fix: the protocol reader now uses an explicit sentinel for an unsupported ABI
method. The API returns:

```json
{ "disputeStatus": "unavailable", "disputed": null, "dispute": null }
```

`open` and `clear` are still returned when the contract can answer. Two API
tests and a container re-test cover the behavior.

### 2.2 Response headers (Low)

The backend now sets `X-Content-Type-Options: nosniff`,
`Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`.
A test asserts that no `access-control-allow-origin` header is emitted.

No CORS middleware was added. The Next.js frontend does not call the backend.
Cross-origin browser access is not required, so no origin allowlist is needed.
Add one only when a real browser client needs it, and keep it explicit.

---

## 3. Open gaps

| ID | Severity | Gap | Effect | Needed |
|---|---|---|---|---|
| S-01 | **High** | Live admin is one key, thresholds 0/0/0 | One key can mint, revoke, whitelist and rotate admin | Apply the staged 2-of-3 migration, then the timelock, with owner approval |
| S-02 | **High** | Both live oracles are project-run; one is the admin | A compromised majority can move the median; this is not independent decentralization | Three independent operators; 2-of-3 quorum; published provenance |
| S-03 | **High** | Source ABI v3 is not deployed | No live dispute, signal ageing or provenance; the API reports those as unavailable | Rebuild and redeploy with a funded key; migrate aggregator references |
| S-04 | **High** | No independent security audit | Unknown unknowns in contracts and admin flows | Commission an audit; scope below |
| S-05 | Medium | Contract accepts any 32 bytes as a credential commitment | A bare hash of a predictable document can be confirmed; identical documents are linkable | Contract-side commitment format or issuer policy enforcement, then redeploy |
| S-06 | Medium | Score gaming: governance signal is a `manage_data` heuristic; no economic decay | Cheap activity can still raise part of the score | Canonical governance source; decay; independent evidence |
| S-07 | Medium | TTL ~100,000 ledgers; keeper is unit-tested, not run live | Idle credentials or tokens can archive and read as invalid | Longer TTL or a scheduled keeper with a maintained index |
| S-08 | Medium | Redis-backed rate limit and idempotency are unit-tested with an injected client, not deployed | Multi-replica protection is unproven in a real deployment | Deploy Redis and run a two-replica test |
| S-09 | Medium | No public backend deployment | No public `/health`, `/v1`, rate-limit or auth evidence | Apply `render.yaml`; configure secrets |
| S-10 | Medium | Real Freighter connect/sign not run | Wallet rejection, wrong-network and confirmation paths are unverified in a browser | Run the manual procedure with Chrome and Freighter |
| S-11 | Low | No API request-size or timeout tuning beyond the 64 kB body limit | Slow upstream calls can hold a request | Add upstream timeouts and a request deadline |
| S-12 | Low | No secret manager; environment variables only | Rotation is manual | Use the platform secret store and rotate on a schedule |
| S-13 | Low | No CORS, CSP or security-header review for the API beyond the three headers above | Low risk while no browser calls the API | Revisit when browser access is added |

---

## 4. Privacy review

| Area | State | Note |
|---|---|---|
| Personal documents on chain | Never stored | Only a 32-byte commitment is stored |
| Salts | Generated by the SDK, kept off chain | The contract does not enforce a salted format |
| Domain separation | `oir.v1` preimage in `sdk/src/commitment.ts` | Issuer-side only |
| Credential metadata | Issuer, subject, type, commitment, timestamps are public | This is the design; it is address-linkable |
| Credential enumeration | Event discovery is bounded by the RPC window | Manual type checks are still possible |
| API responses | Read endpoints return public chain state only | No salts, keys or documents |
| Logs | JSON audit lines exclude keys, secrets and signed XDR | Addresses and transaction hashes are logged |
| Admin access | API-key gated, constant-time compare | Keys are environment variables |
| Oracle submissions | API-key gated; signed by `ORACLE_SECRET` | No replay window in the live contract |
| Public profile | Address, score, credential count | Intentionally minimal |
| Selective disclosure | Not implemented | Documented limitation; do not claim it |

The public verification page reveals only the identity status, a score and
whether a named credential exists. It does not reveal salts or documents.

---

## 5. Independent audit scope (prepared, not commissioned)

An auditor should review:

1. `contracts/soulbound-token`, `credential-registry`, `reputation-score`,
   `identity-aggregator` and `timelock-controller`.
2. Authorization on every privileged path, including re-initialization and
   admin transfer.
3. Oracle quorum math, median behavior, stale-signal handling and dispute
   freezing.
4. Credential commitment construction and the gap between the SDK helper and
   contract enforcement.
5. TTL and archival behavior under real ledger growth.
6. Backend auth, rate limiting, idempotency, audit logging and the new
   unavailable-status semantics.
7. The 2-of-3 migration and timelock handover scripts.
8. Key-management and incident-response procedures.

Deliverable requested: findings by severity, reproduction steps, and a
statement of what was and was not covered.

---

## 6. Residual risk statement

The protocol is not production-ready. It is a Testnet prototype with a
single-key admin, project-run oracles, an undeployed ABI update and no
independent audit. The fixes in this pass reduce a false-safe API result and add
baseline headers. They do not change the trust model.
