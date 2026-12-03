# Security Review

> **Disclaimer:** This document summarizes an internal engineering security review. It is **not** an independent third-party security audit or formal certification.

---

## 1. Smart Contract Controls

### Authorization & Access Control
- **Initialization:** All four contracts enforce `admin.require_auth()` inside `initialize()` and guard against re-initialization via `Error::AlreadyInitialized`.
- **Admin Rotation:** All four contracts implement `transfer_admin(new_admin)` requiring authorization from both the current admin and `new_admin`.
- **Issuer & Oracle Governance:** `credential-registry` supports `add_issuer` / `remove_issuer`; `reputation-score` supports `add_oracle` / `remove_oracle`.
- **Soulbound Restrictions:** `soulbound-token` exposes no `transfer` function, enforces one token per address (`Error::AlreadyExists`), and returns `true` from `locked()`.

### Credential Integrity & Privacy
- **Cross-Issuer Overwrite Protection:** `credential-registry::issue` rejects overwriting an active (non-expired) credential issued by a different whitelisted issuer (`Error::AlreadyExists`).
- **Input Validation:** Enforces 32-byte `content_hash` (SHA-256), non-empty `credential_type` (≤ 64 bytes), non-empty `uri` (≤ 256 bytes), and rejects already-expired timestamps (`Error::Expired`).
- **Privacy:** Only SHA-256 content hashes and metadata URIs are stored on-chain; PII remains off-chain. Selective-disclosure ZK proof verification is not yet implemented.

### Reputation Scoring & Arithmetic Safety
- **Formula:** `(tx_volume * 250 + credential_count * 300 + governance_votes * 150 + account_age_days * 150 + defi_interactions * 150) / 100`
- **Bounds:** Each signal is clamped to `[0, 100]` (`u32::min(100)`), guaranteeing `weighted <= 100_000` (no `u32` overflow) and final score clamped to `[0, 1000]`.
- **Oracle Trust:** `submit_signals` requires `oracle.require_auth()` and whitelist membership. Compromise of a whitelisted oracle key allows arbitrary score updates for subjects until `remove_oracle` is called.

### Soroban Storage & TTL Management
- All contracts call `extend_ttl` on both `instance` storage (admin, whitelists, sibling addresses) and `persistent` storage (tokens, credentials, subject type indices, signals) on reads and writes.

---

## 2. Backend & Dependency Security

- **API Security:** `backend/src/app.js` disables `x-powered-by`, sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, enforces a 32 KB JSON body limit, applies an in-memory per-IP rate limiter (`429`), and protects write endpoints (`POST /signals/:address`, `POST /credentials/issue`) with `x-api-key`.
- **Horizon Resilience:** All Horizon requests use `AbortSignal.timeout(10_000)` and paginated reads.
- **Remaining Dependency Advisories (`npm audit`):**
  - `app/`: `2 vulnerabilities (1 high, 1 critical)` on `next <=16.3.0-preview.10` / `postcss` (upgraded to `next@^14.2.35`; clearing remaining advisories requires a major Next.js 16 + React 19 upgrade).
  - `backend/` & `sdk/`: `2 high` on transitive `toml <=5.0.0` via `@stellar/stellar-sdk <=15.1.0` (clearing requires a major `@stellar/stellar-sdk@17.x` upgrade).
