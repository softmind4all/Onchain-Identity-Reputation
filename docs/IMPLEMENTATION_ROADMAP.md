# Implementation Roadmap

## Phase A — Governance & Contract Hardening (Contracts)
1. **Multisig & Timelock Contracts:**
   - Implement `contracts/multisig` (2-of-3 M-of-N signer threshold, proposal/approve/execute/cancel, replay-safe nonces).
   - Implement `contracts/timelock-controller` (configurable min delay, `schedule`, `execute`, `cancel`, authorized proposer/executor, replay-safe operation IDs).
2. **Existing Contract Security & Interface Additions:**
   - Add `admin()` getter to `credential-registry`, `reputation-score`, and `identity-aggregator`.
   - Add `upgrade(new_wasm_hash)` (admin-gated) to all 4 contracts for future timelocked upgrades.
   - Add explicit `extend_ttl` maintenance entry points on persistent keys.
   - Clean up empty `SubjectTypes` on `credential-registry::revoke`.
3. **Oracle Decentralization (`contracts/reputation-score`):**
   - Support ≥ 3 independent oracle identities with per-oracle attestation storage (`OracleAttestation(subject, oracle)`).
   - Enforce configurable `min_quorum` (e.g., 3), median calculation across fresh attestations, disagreement/outlier threshold checks, data freshness window (`max_age_secs`), and `dispute` / `resolve_dispute` mechanism.
   - Preserve backward-compatible `score()` and `signals()` read interfaces while adding time-decay/freshness awareness.
4. **Credential Privacy (`contracts/credential-registry`):**
   - Add salted, domain-separated commitment helper & verification (`verify_commitment`), plus SDK commitment utilities (`SHA-256` with domain tag + 32-byte salt).
   - Document ZK proof evaluation and boundaries honestly.

## Phase B — Backend, SDK & Frontend Hardening
1. **Backend:** `crypto.timingSafeEqual` for API keys, bounded/pruned rate limiter, strict input validation (`activeCredentials`, `governanceVotes`, `expiresAt`), structured JSON logging, retry/backoff for Horizon & Soroban RPC, Sybil-resistant signal scoring (diminishing returns, self-transfer/duplicate filtering, cost-weighting), and TTL keeper utility.
2. **SDK:** Add governance/timelock/multisig clients or helpers, oracle attestation/dispute methods, salted commitment helpers, RPC retry/timeout, and integration tests.
3. **Frontend:** Memoize SDK config, validate Stellar addresses, detect Freighter network mismatch, surface signal staleness/dispute status, and improve error/loading states.

## Phase C — CI/CD, Testnet Verification & Final Deliverables
1. Update `.github/workflows/*.yml` to enforce `cargo fmt --check`, `cargo clippy -D warnings`, `npm run lint`, and full tests/builds.
2. Build all WASMs, deploy hardened v2 contracts + `multisig` + `timelock-controller` to Stellar Testnet, migrate admin authority, and verify E2E with real transaction hashes.
3. Produce final reports (`FINAL_DEVELOPMENT_REPORT.md`, `SECURITY_HARDENING_REPORT.md`, `TESTNET_VERIFICATION_REPORT.md`, `PRODUCTION_READINESS_CHECKLIST.md`, `UPDATED_DEVELOPMENT_ROADMAP.md`).
