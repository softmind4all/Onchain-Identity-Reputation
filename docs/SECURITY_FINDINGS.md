# Security Findings

This document separates **confirmed vulnerabilities/weaknesses** observed in the codebase from **potential risks & architectural recommendations**.

---

## 1. Confirmed Problems

| ID | Severity | Component | Finding |
|---|---|---|---|
| **SEC-01** | **Critical** | `contracts/*` | **Single-Point-of-Failure Admin:** All 4 contracts are controlled by a single EOA `Admin` (`GAU4...A4OT`) with no multisig or timelock delay. Key compromise allows instant `mint`, `revoke`, `add_issuer`, `add_oracle`, and `update_contract`. |
| **SEC-02** | **High** | `contracts/reputation-score` | **Unilateral Oracle Score Manipulation:** Any single whitelisted oracle can unilaterally overwrite any subject's reputation signals to `[0..100]` (`score` `[0..1000]`) without quorum, median consensus, freshness validation, or dispute window. |
| **SEC-03** | **High** | `backend/src/app.js` | **Unvalidated Caller-Supplied Signal Inputs:** `POST /signals/:address` accepts `req.body.activeCredentials` and `req.body.governanceVotes` directly from the HTTP request without bounds/type validation or on-chain verification, allowing inflated signal values if an API client is compromised or misconfigured. |
| **SEC-04** | **Medium** | `backend/src/app.js` | **Timing Side-Channel & Unbounded Rate-Limit Map:** `requireApiKey` uses `provided !== expected` instead of `crypto.timingSafeEqual`. `rateBuckets` grows unboundedly with distinct source IPs, risking memory exhaustion under DoS. |
| **SEC-05** | **Medium** | `backend/src/app.js` | **Unvalidated `expiresAt` in Credential Issuance:** `POST /credentials/issue` passes `expiresAt` to `BigInt(expiresAt)` without validating that it is a non-negative integer and not in the past, causing unhandled `502` errors or invalid transactions. |
| **SEC-06** | **Medium** | `contracts/credential-registry`, `reputation-score`, `identity-aggregator` | **Missing `admin()` View Function:** Only `soulbound-token` exposes `admin()`, preventing automated or external verification of admin migration state on the other 3 contracts. |
| **SEC-07** | **Medium** | `contracts/credential-registry` | **Predictable Content Hash Risk & Metadata Leakage:** On-chain `content_hash` has no domain-separated salt enforcement, enabling dictionary/rainbow-table correlation if callers hash predictable payloads; `SubjectTypes` exposes all credential types per subject. |
| **SEC-08** | **Low** | `contracts/credential-registry` | **Storage Bloat on Revoke:** `revoke()` stores an empty `Vec` in `DataKey::SubjectTypes(subject)` instead of removing the persistent entry when the last credential is revoked. |

---

## 2. Potential Risks & Recommendations

- **RISK-01 (Upgradeability):** Existing Testnet contracts have no `upgrade(new_wasm_hash)` entrypoint. Deploying hardened v2 contracts is required; `identity-aggregator` should be pointed to v2 contracts or redeployed alongside `timelock-controller` and `multisig`.
- **RISK-02 (Sybil / Wash Trading):** `backend/src/signals.js` counts raw transaction and DeFi operation counts linearly. Recommend diminishing returns (sqrt/log), duplicate/self-transfer filtering, and value/fee weighting.
- **RISK-03 (TTL Expiration Under Inactivity):** Persistent entries (`Token`, `Credential`, `SubjectTypes`, `Signals`) expire after ~30 days without reads/writes. Recommend explicit TTL maintenance entry points and an automated keeper job.
- **RISK-04 (Dependency Advisories):** `next@14.2.35` and `@stellar/stellar-sdk@12.3.0` carry upstream advisories requiring major-version upgrades (`next@16` + React 19, `@stellar/stellar-sdk@17`) as documented in `docs/DEPENDENCY_SECURITY_REVIEW.md`.
