# Updated Development Roadmap

## Completed in This Hardening Cycle
- Implemented `contracts/multisig` (M-of-N) and `contracts/timelock-controller`.
- Upgraded `reputation-score` to multi-oracle median quorum, freshness decay, and dispute/resolution.
- Added salted domain-separated credential commitments (`verify_commitment`) to `credential-registry`.
- Added `admin()`, `upgrade()`, and explicit `extend_*_ttl()` entry points across contracts.
- Hardened `backend/` (timing-safe auth, bounded rate-limit map, input validation, Horizon retries, Sybil-resistant diminishing-returns scoring, TTL keeper).
- Hardened `sdk/` (RPC retries, new governance/dispute/commitment/TTL methods) and `app/` (memoized config, address validation, Freighter network check, dispute badge).
- Deployed all 6 contracts to Stellar Testnet and verified E2E.

## Next Milestones (Pre-Mainnet)
1. **External Smart Contract Audit:** Commission independent audit of all 6 Soroban contracts.
2. **Governance Ceremony:** Initialize Mainnet `TimelockController` with `Multisig` as admin using hardware-wallet signers and a ≥ 24h `min_delay`.
3. **Distributed Backend Infrastructure:** Replace in-memory rate limiting with Redis and deploy `ttl-keeper.js` as a scheduled cron job.
4. **Major Dependency Upgrades:** Migrate `app/` to Next.js 16 + React 19 and `backend/` + `sdk/` to `@stellar/stellar-sdk@17.x`.
5. **Browser E2E & ZK Research:** Add Playwright E2E suite for Freighter flows and evaluate Soroban BLS12-381 / Groth16 selective-disclosure circuits.
