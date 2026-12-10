# Project Current State

**Assessment Date:** 2026-12-10  
**Repository:** `softmind4all/Onchain-Identity-Reputation`  
**Network:** Stellar Testnet (`Test SDF Network ; September 2015`)  
**RPC URL:** `https://soroban-testnet.stellar.org`

---

## 1. Repository Architecture

The workspace is a monorepo composed of five Rust/Soroban crates, a Node.js Express oracle/issuer backend, a TypeScript SDK, and a Next.js 14 frontend:

| Component | Path | Purpose |
|---|---|---|
| Shared Types & Constants | `contracts/shared/` | Common `Error` enum, score bounds (`[0, 1000]`), TTL constants (`100_800` threshold, `518_400` bump) |
| Soulbound Token | `contracts/soulbound-token/` | Non-transferable identity token (`one per address`), `mint`, `revoke`, `has_token`, `get`, `locked`, `admin`, `transfer_admin` |
| Credential Registry | `contracts/credential-registry/` | Whitelisted-issuer W3C-style credential anchors (`issue`, `revoke`, `verify`, `get`, `active_count`, `add_issuer`, `remove_issuer`) |
| Reputation Score | `contracts/reputation-score/` | Whitelisted-oracle 5-signal weighted reputation score `[0, 1000]` (`submit_signals`, `score`, `signals`, `add_oracle`, `remove_oracle`) |
| Identity Aggregator | `contracts/identity-aggregator/` | Cross-contract read aggregator (`profile`, `has_token`, `update_contract`) |
| Oracle & Issuer Backend | `backend/` | Express API (`GET /health`, `GET /signals/:address`, `POST /signals/:address`, `POST /credentials/issue`) using Horizon + Soroban RPC |
| TypeScript SDK | `sdk/` | `@stellar-identity/sdk` clients (`SoulboundTokenClient`, `CredentialRegistryClient`, `ReputationScoreClient`, `IdentityAggregatorClient`) |
| Frontend Dashboard | `app/` | Next.js 14 App Router UI with `@stellar/freighter-api` wallet connection, profile lookup, credential verify, and SBT mint |

---

## 2. Live Stellar Testnet State

Verified on-chain via `stellar contract invoke` against `https://soroban-testnet.stellar.org`:

- **Admin / Deployer:** `GAU4HJ2WWN3ZABV5DNB4VUL3G5Y7VNH45JIYJMGYFQEEYPP5IXG4A4OT` (`audit-deployer`)
- **Contracts:**
  - `soulbound-token`: `CB7O4Q6IVF6E3EGBQRVIXELWDJMSVNN2WHTTTI65JO7EV6ZX4UEUG4PL` (admin verified = `GAU4...A4OT`)
  - `credential-registry`: `CDGXB7XSXPTXTORP2IEXA5XMH6EUDT2KT2Q3KHT3G4IIQT5JDWMHPIMR`
  - `reputation-score`: `CD3AMOMTQCWYGUDYCYK34HBL37IPKUD2ILMRGZGRNKOU7Q4AHCSSSXNZ`
  - `identity-aggregator`: `CBPOXWZDGCJOV32ZTH5BNXT3VPWUJKSG4C3T7SUDZUUH4QNICE63NVDQ`
- **Verified Live Profile (`GAU4...A4OT`):** `has_soulbound: true`, `credential_count: 1`, `reputation_score: 545`.
- **Governance Contracts:** **None deployed or present in repository.** No `timelock-controller` or `multisig` contract exists yet.

---

## 3. Baseline Test & Build Results (Observed)

| Suite | Command | Result |
|---|---|---|
| Rust Contracts | `cargo test --workspace` | **22 passed, 0 failed** (`soulbound-token`: 7, `credential-registry`: 6, `reputation-score`: 6, `identity-aggregator`: 3, `shared`: 0) |
| Backend | `cd backend && npm test` | **13 passed, 0 failed** (2 suites) |
| SDK | `cd sdk && npm test` | **8 passed, 0 failed** (2 suites) |
| Frontend | `cd app && npm test` | **4 passed, 0 failed** (1 suite) |

---

## 4. Working Tree State

- Modified (unstaged, user-owned): `README.md` (adds link to `docs/DEPENDENCY_SECURITY_REVIEW.md`)
- Untracked (user-owned): `docs/DEPENDENCY_SECURITY_REVIEW.md`
- Both preserved untouched.
