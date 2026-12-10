# Security Hardening Report

**Assessment & Hardening Date:** 2026-12-10

---

## 1. Vulnerabilities Fixed & Verified by Tests

| ID | Issue | Fix Implemented | Regression Verification |
|---|---|---|---|
| **SEC-01** | Single-EOA admin with no multisig or timelock | Implemented `contracts/multisig` (2-of-3) and `contracts/timelock-controller` (mandatory delay + cancel + replay protection) | Rust unit tests (`multisig`: 4, `timelock-controller`: 3) + live Testnet 2-of-3 execute & timelock delay/cancel |
| **SEC-02** | Single oracle could unilaterally overwrite reputation scores | Implemented `min_quorum`, per-oracle `OracleAttestation`, median aggregation, freshness filtering, and `dispute_score` / `resolve_dispute` | `three_oracle_quorum_and_median_filters_outlier`, `stale_attestations_excluded_and_score_decays`, `dispute_freezes_score_and_blocks_updates_until_resolved` + Testnet 3-oracle quorum |
| **SEC-03** | Backend `POST /signals/:address` accepted unbounded `activeCredentials` / `governanceVotes` | Added `parseNonNegInt` bounds validation (`[0, 1000]` and `[0, 10_000]`) returning HTTP `400` | `backend/tests/app.test.js` (`rejects invalid activeCredentials and past expiresAt`) |
| **SEC-04** | Non-constant-time API key check & unbounded `rateBuckets` Map | Replaced `!==` with `crypto.timingSafeEqual` and added `pruneRateBuckets` (`MAX_RATE_BUCKETS = 10_000`) | `backend/tests/app.test.js` (auth `401` + rate-limit `429`) |
| **SEC-05** | Unvalidated `expiresAt` in `POST /credentials/issue` | Enforced integer `0` or future Unix timestamp (`> nowSec`) | `backend/tests/app.test.js` (`400` on past `expiresAt`) |
| **SEC-06** | Missing `admin()` getters & `upgrade()` on contracts | Added `admin()` and admin-gated `upgrade(new_wasm_hash)` to all v2 contracts | `credential-registry` & `reputation-score` unit tests + live Testnet |
| **SEC-07** | Predictable credential `content_hash` risk | Added `compute_commitment` and `verify_commitment` using domain tag `stellar-identity:cred:v1` + 32-byte salt | `salted_commitment_verifies_and_domain_separates` + live Testnet `verify_commitment == true` |
| **SEC-08** | Empty `SubjectTypes` vector retained on `revoke()` | Removed `SubjectTypes` persistent key when `updated.is_empty()` | `credential-registry::revoke_and_remove_issuer` |

---

## 2. Explicit Scope & Honest Limitations

- **Zero-Knowledge Proofs:** Selective-disclosure ZK proofs (e.g., Groth16 / BLS12-381) are **not** implemented; credential privacy currently relies on off-chain PII storage and salted, domain-separated SHA-256 commitments (`verify_commitment`).
- **v1 Testnet Contracts:** The original v1 Testnet contracts (`CB7O...G4PL`, `CDGX...PIMR`, `CD3A...SXNZ`, `CBPO...NVDQ`) lack `upgrade()`, so hardened logic was deployed as v2 instances.
- **Dependency Advisories:** Upstream `next@14.2.35` and `@stellar/stellar-sdk@12.3.0` advisories remain documented in `docs/DEPENDENCY_SECURITY_REVIEW.md` and require planned major upgrades (`next@16`, `@stellar/stellar-sdk@17`).
