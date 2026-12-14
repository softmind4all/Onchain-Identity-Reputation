# Independent security audit package

Status: **prepared, not commissioned.** No audit has been performed. Do not
describe the project as audited until an auditor delivers a report.

Baseline commit: `85431d2ec16d24f740d9d5433e8766b1f5d6d708` (branch `main`,
2026-12-14). Network: Stellar Testnet only. Nothing is deployed to Mainnet.

## 1. What to review

1. Contracts in `contracts/`: `soulbound-token`, `credential-registry`,
   `reputation-score`, `identity-aggregator`, `timelock-controller`, plus
   `contracts/identity-common` if present.
2. Authorization on every privileged path: initialize, admin transfer,
   oracle set changes, mint, issue, revoke, dispute resolution.
3. Oracle quorum math, median behavior, stale-signal handling and dispute
   freezing (`docs/scoring-model.md`).
4. Credential commitment construction and the gap between the SDK helper
   (`sdk/src/commitment.ts`) and contract enforcement.
5. TTL and archival behavior under ledger growth (`docs/ttl-keeper.md`,
   `docs/incident-response.md` section 6).
6. Backend auth, rate limiting, idempotency, audit logging, CORS and the
   unavailable-status semantics (`backend/`, `docs/api.md`).
7. The 2-of-3 admin migration and timelock handover scripts
   (`scripts/migrate-admin-to-multisig.sh`, `scripts/migrate-to-timelock.sh`,
   `docs/multisig-admin.md`, `docs/timelock-controller.md`).
8. Key-management, incident response and secret handling
   (`SECURITY.md`, `docs/incident-response.md`).

## 2. How to reproduce the checks

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build-wasm.sh --check            # reproducible WASM manifest
./scripts/verify-testnet-evidence.sh       # reads the public Testnet index
cd sdk && npm ci && npm test && npm run lint
cd ../backend && npm ci && npm test
cd ../app && npm ci && npm test && npm run build && npm run test:e2e
cd ../examples/lending-credit && npm ci && npm test
cd ../dao-governance && npm ci && npm test
cd ../identity-verifier && npm ci && npm test
```

Read-only live checks: `node sdk/scripts/verify-testnet-reads.mjs` and the
public site <https://onchain-identity-app.vercel.app>.

## 3. Deployed state to review

Deployment 2 (2026-12-13), ABI v3. IDs are in `TESTNET_DEPLOYMENT_EVIDENCE.md`
and in the live site footer:

| Contract | ID |
|---|---|
| soulbound-token | `CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5` |
| credential-registry | `CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH` |
| reputation-score | `CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU` |
| identity-aggregator | `CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME` |
| timelock-controller | not deployed |

Admin is a single Testnet key (`GBWBTI…I3HQ`) with 0/0/0 thresholds. The 2-of-3
migration is prepared but not executed.

## 4. Known limitations to include in scope

- Identity recovery and wallet migration are not implemented
  (`docs/identity-recovery.md`).
- Credential renewal and issuer suspension are not implemented.
- Oracles are both project-run; independence is not achieved.
- No independent audit. No Mainnet deployment.

## 5. Deliverable requested

Findings by severity, reproduction steps, and a statement of what was and was
not covered. Compare the deployed wasm hashes with the source build.

## 6. Materials to hand over

- This file and `UPDATED_SECURITY_GAP_REPORT.md` section 5.
- `TESTNET_DEPLOYMENT_EVIDENCE.md` and `docs/evidence/`.
- `contracts/wasm-manifest.json` and the reproducible build script.
- `FINAL_ACCEPTANCE_REPORT.md` for the current status by area.
