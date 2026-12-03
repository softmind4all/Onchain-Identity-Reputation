# Production Readiness Assessment

## Current Status
- **Stellar Testnet:** **Ready** — all 4 contracts are compiled, hardened, deployed, and verified end-to-end on Testnet alongside the TypeScript SDK.
- **Stellar Mainnet:** **NOT Production-Ready** — do not deploy to Mainnet until all blockers below are resolved.

---

## Implemented vs. Deferred Functionality

| Feature | Status | Notes |
|---|---|---|
| `soulbound-token`, `credential-registry`, `reputation-score`, `identity-aggregator` | **Implemented & Testnet Verified** | Includes TTL management, admin rotation, issuer/oracle revocation, and cross-contract `profile()` |
| TypeScript SDK (`@stellar-identity/sdk`) | **Implemented & Testnet Verified** | Supports simulation, signing (`Keypair` / wallet callback), submission, and polling |
| Oracle & Issuer REST Backend (`backend/`) | **Implemented & Locally Tested** | Horizon pagination, creation-time age, security headers, rate limiting, API-key-gated write endpoints |
| Next.js Dashboard (`app/`) | **Implemented & Built** | Freighter connect/disconnect, profile lookup, credential verify, SBT minting |
| ZK Proof Selective Disclosure | **Not Implemented** | Planned future extension |

---

## Outstanding Blockers for Mainnet

1. **Independent Security Audit:** No third-party smart contract audit has been performed.
2. **Multi-Sig / Governance Admin:** All contracts currently use a single `Admin` address; Mainnet requires multi-sig or DAO governance.
3. **Distributed Rate Limiting:** `backend/` uses an in-memory per-process rate limiter; multi-instance deployments require Redis or an API gateway.
4. **Remaining Major Dependency Advisories:** Upgrade `next` (`14.2.35` → `16.x` + React 19) and `@stellar/stellar-sdk` (`12.3.0` → `17.x`) when ready to absorb breaking changes.
5. **Browser E2E Testing:** Add Playwright/Cypress tests for the Freighter wallet signing UX.
