# Independent security audit package

Status: **prepared, not commissioned.** No independent audit has been
performed. Do not describe the project as audited until an auditor delivers a
report.

> **Updated 2026-12-14:** this package is retained as the original audit scope,
> but its deployment table and limitations below are from Deployment 2 and are
> superseded by the current internal review package
> [`SECURITY_REVIEW_PACKAGE.md`](../SECURITY_REVIEW_PACKAGE.md), which records
> Deployment 3 (live 2-of-3 admin + timelock, project-held signer custody) and
> Deployment 4 (single-admin validation deployment), plus the implemented
> recovery, renewal, suspension, selective disclosure and event-history work.

Current review baseline: `main` at `d4cd423` plus the 2026-12-14 real-extension
evidence and docs updates; see [`SECURITY_REVIEW_PACKAGE.md`](../SECURITY_REVIEW_PACKAGE.md).
The historical baseline of this original package was `85431d2ec16d24f740d9d5433e8766b1f5d6d708`.
Network: Stellar Testnet only. Nothing is deployed to Mainnet.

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

Deployment 3 (2026-12-14), live hosted services — current source including
recovery, credential ABI v2 and reputation ABI v4. Full IDs, WASM hashes and
history are in `TESTNET_DEPLOYMENT_EVIDENCE.md` and in the live site footer.
Deployment 4 is the single-admin validation deployment (IDs in the same file):

| Contract | ID |
|---|---|
| soulbound-token | `CAFPJ3L23BCNMZNA34K6YJDT5Y7DND5K3ZSMXTHRIS4LO77OLOXS7H2T` |
| credential-registry | `CCKLYDJPO6Q5B4SNPDPIF7ON3ZDUUBAEF3STQ6RE5IZMDFZMKEUM2OAG` |
| reputation-score | `CDPEJ4PEGXZVPTCPTBLKDYWLOGKQFA4VJFG5NGXQML6WYUMS7XGGGDWW` |
| identity-aggregator | `CBYLHODKGQ7GZMHGGSVKXVRG2C5V7P6L4QXMGZOF2UIY22KUGWJVMCJB` |
| timelock-controller | `CDDQPJV5Q6J6VQLUCXHHEOOOUAB34DL55T3SOBVUXEKNKZZRJPCC4YLN` |

Deployment 3 uses a 2-of-3 admin (`GBRHEICE…S236W`) and the timelock holds all
four protocol contract admins; the three signer keys were generated in the same
workspace, so custody independence is not achieved. Deployment 2 (2026-12-13)
and earlier are historical. Deployment 4 is a single-admin validation
deployment, not the live hosted deployment.

## 4. Known limitations to include in scope

- Oracles are project-run on Deployment 3 and Deployment 4; independence is not
  achieved (`ORACLE_INDEPENDENCE_REPORT.md`).
- SDK/UI recovery `begin_recovery` dual authorization is implemented through
  auth-entry signing (all-in-one and handoff APIs, Freighter `signAuthEntry`)
  and exercised on Deployment 4; real-extension UI automation is still
  outstanding for the main-app recovery handoff and dispute workflow (a real
  Freighter/Varial 5.54.0 run of the lending gateway connect/SEP-53/disclosure
  flow is recorded in `docs/evidence/deployment4-real-freighter-extension-flow.txt`),
  and Deployment 3 admin calls go through the timelock.
- Selective disclosure (`oir.sd.v1`) is a custom hash-based scheme, not
  zero-knowledge and not externally reviewed; challenge store is in-memory.
- Event history/discovery is bounded by the RPC rolling window (~10,000
  ledgers observed on public Testnet).
- No independent audit. No Mainnet deployment.
- Earlier recovery/renewal/suspension gaps are now implemented on Deployment 3
  and Deployment 4.

## 5. Deliverable requested

Findings by severity, reproduction steps, and a statement of what was and was
not covered. Compare the deployed wasm hashes with the source build.

## 6. Materials to hand over

- This file and `UPDATED_SECURITY_GAP_REPORT.md` section 5.
- `TESTNET_DEPLOYMENT_EVIDENCE.md` and `docs/evidence/`.
- `contracts/wasm-manifest.json` and the reproducible build script.
- `FINAL_ACCEPTANCE_REPORT.md` for the current status by area.
