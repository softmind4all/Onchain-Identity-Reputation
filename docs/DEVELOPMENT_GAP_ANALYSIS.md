# Development Gap Analysis

This document compares the current `Onchain-Identity-Reputation` implementation against production-readiness requirements across governance, oracle decentralization, reputation hardening, credential privacy, storage reliability, application layers, and CI/CD.

---

## 1. Governance & Upgradeability
- **Missing Multisig & Timelock:** All 4 contracts use a single `Admin` address (`DataKey::Admin`). Neither a 2-of-3 multisig contract nor a timelock controller exists in `contracts/`.
- **No In-Place Contract Upgradeability:** None of the 4 deployed contracts implement `upgrade(new_wasm_hash)`. Existing Testnet instances cannot be upgraded in place; hardened contract logic requires deploying v2 contracts and migrating `identity-aggregator` pointers (or deploying a v2 suite under timelock + multisig governance).
- **Missing `admin()` Getters:** `credential-registry`, `reputation-score`, and `identity-aggregator` do not expose an `admin()` view method (only `soulbound-token` does), preventing uniform post-migration admin verification.

## 2. Oracle Decentralization
- **Single-Oracle Overwrite:** `reputation-score::submit_signals` lets any single whitelisted oracle overwrite `DataKey::Signals(subject)` immediately.
- **No Quorum or Median Aggregation:** There is no requirement for multiple independent oracles (e.g., ≥ 3) to attest before a score is finalized, nor median/outlier filtering.
- **No Freshness / Dispute / Provenance:** No data freshness window, no per-oracle attestation history, and no dispute/freeze/correction mechanism.

## 3. Reputation Engine Hardening
- **Linear, Sybil-Vulnerable Signals:** `backend/src/signals.js` uses linear scaling (`txVolume`, `defiInteractions`) that rewards repetitive/wash transactions equally with organic activity.
- **No Cost-Weighting or Diminishing Returns:** No fee/value weighting, no logarithmic/square-root diminishing returns, and no duplicate/self-transfer pattern detection.
- **No On-Chain Decay:** `reputation-score::score()` does not account for `updated_at` staleness or apply time-decay.

## 4. Credential Privacy
- **Unstructured Content Hash:** `credential-registry` accepts any 32-byte `content_hash` without enforcing domain-separated salted commitments.
- **Public Type Enumeration:** `SubjectTypes(subject)` publicly lists all credential types held by a subject, creating correlation/metadata leakage.
- **Zero-Knowledge Proofs:** Not implemented (and must not be claimed as implemented without a working, tested proof system).

## 5. Storage & TTL Reliability
- **No Dedicated TTL Maintenance Entry Points:** Contracts only extend TTLs opportunistically on reads/writes. There is no explicit `extend_storage_ttl` / maintenance function or automated keeper script.
- **Empty `SubjectTypes` Retention:** `credential-registry::revoke` writes an empty `Vec` back to persistent storage instead of removing the key.
- **No Ledger-Advancement / Expiration Tests:** Existing Rust tests do not test TTL expiration or restoration scenarios.

## 6. Backend, Frontend, SDK & CI/CD
- **Backend:** Non-constant-time API key comparison (`!==`), unbounded `rateBuckets` Map, unvalidated `activeCredentials` / `governanceVotes` / `expiresAt` inputs, no structured logging, no retry/backoff on Horizon/Soroban RPC.
- **Frontend:** Recreates SDK config per render, lacks address validation, lacks Freighter network mismatch warning, lacks commitment/dispute/governance visibility.
- **SDK:** Missing governance, dispute, TTL maintenance, and commitment helpers; no retry/timeout handling on RPC calls.
- **CI/CD:** `contracts.yml` omits `cargo fmt --check` and `cargo clippy`; `sdk.yml` omits `npm run lint`; no browser E2E tests exist.
