# Updated Testnet Verification Report

> **Superseded for contract IDs.** This report describes Deployment 1. The
> authoritative deployment is Deployment 2 (2026-12-13); its IDs, write-path
> transactions and verification commands are in
> [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) and
> [`FINAL_ACCEPTANCE_REPORT.md`](FINAL_ACCEPTANCE_REPORT.md).

**Date:** 2026-12-13
**Network:** Stellar Testnet only
**RPC:** `https://soroban-testnet.stellar.org`
**Horizon:** `https://horizon-testnet.stellar.org`
**Canonical contract evidence:** `TESTNET_DEPLOYMENT_EVIDENCE.md`

This report separates **read-only checks executed on 2026-12-13** from
**write-path transactions recorded on 2026-12-03** and from **workflows that
are blocked**. No transaction hash below was created in this pass. No deployed
contract, ID or historical record was changed.

---

## 1. Deployed artifacts under test

| Contract | Contract ID | Deployed WASM SHA-256 |
|---|---|---|
| soulbound-token | `CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY` | `4ea325843b38664e…` |
| credential-registry (v2) | `CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V` | `facccf91cf278e49…` |
| reputation-score (quorum) | `CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2` | `2c5b1c363c9d2a6d…` |
| identity-aggregator | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` | `2542c540fdf24a33…` |

Source manifest (`contracts/wasm-manifest.json`) has different hashes. The
source is **ahead of** the deployment. The three missing methods below prove it.

Subject used for reads:
`GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX`

---

## 2. Read-only checks executed 2026-12-13

These checks do not sign and do not submit. Transaction hash and explorer link
are `n/a` because no transaction exists.

| # | Test | Expected | Actual | Status |
|---|---|---|---|---|
| B | Identity status read (`soulbound.has`) | boolean | `false` | PASS |
| B2 | Credential count read | integer | `0` | PASS |
| I | Reputation score read | 0–1000 | `637` | PASS |
| I2 | Signal vector read | five signals, timestamp, oracle count | `90/100/0/50/25`, `updatedAt 1796321172`, `oracleCount 2` | PASS |
| H | Oracle set read | 2 addresses | 2 addresses | PASS |
| H2 | Quorum setting read | integer | `2` | PASS |
| M | Aggregator cross-contract profile | profile object | `hasSoulbound:false`, score `637`, credentials `0` | PASS |
| — | Contract existence and WASM hash | 4/4 match record | 4/4 match | PASS |
| — | `version()` | integer | `Error(WasmVm, MissingValue)` | FAIL (gap) |
| — | `dispute_window()` | integer | `Error(WasmVm, MissingValue)` | FAIL (gap) |
| — | `max_signal_age()` | integer | `Error(WasmVm, MissingValue)` | FAIL (gap) |
| — | `dispute(subject)` (direct SDK) | null or record | `Error(WasmVm, MissingValue)` | FAIL (gap) |
| — | `oracle_provenance(address)` (direct SDK) | null or record | `Error(WasmVm, MissingValue)` | FAIL (gap) |

Summaries: `scripts/verify-testnet-evidence.sh` = 4/4 match;
`node sdk/scripts/verify-testnet-reads.mjs` = 8/11.

The five gaps are the **same** ABI-v3 gap, not five separate bugs. They are
reported as unavailable by the API and both reference apps. They are not
suppressed as successful reads.

---

## 3. Backend API checks in a local container

These checks used the built image on `localhost:3301`. This is **not** a public
deployment.

| Test | Expected | Actual | Status |
|---|---|---|---|
| `GET /health` | 200, status ok | 200, `status:"ok"` | PASS |
| `GET /metrics` | Prometheus text | counters and histograms | PASS |
| `GET /v1/identity/:address` | 200, profile | profile, score 637 | PASS |
| `GET /v1/reputation/:address` | 200, score + explanation | 637, formula matches | PASS |
| `GET /v1/credentials/:address/KYC` | 200, status | `absent` | PASS |
| `GET /v1/oracles` | 200, registry | 2 oracles, quorum 2 | PASS |
| `GET /v1/disputes/:address` | no false clear | `disputeStatus:"unavailable"`, `disputed:null` | PASS |
| `POST /signals/:address` no key | 401 | 401 | PASS |
| `POST /signals/:address` wrong key | 401 | 401 | PASS |
| `POST /signals/:address` no key configured | fail safely | 503 `not configured` | PASS |
| `GET /v1/identity/not-an-address` | 400 | 400 `INVALID_ADDRESS` | PASS |
| Read-only mode | no signing capability | `oracleSubmission:false`, `issuerManagement:false` | PASS |

The `disputeStatus:"unavailable"` result is a **fix** from this pass. Before it,
the same endpoint returned `disputed:false`.

---

## 4. Write-path workflows (A–T)

Recorded transactions are from 2026-12-03. I did not re-execute them because
this workspace has no funded Testnet signing key and no Stellar CLI. A recorded
hash is evidence of an earlier run, not of this pass.

| ID | Workflow | Evidence | Status |
|---|---|---|---|
| A | Identity registration and minting | tx `9ae08032…678c8` (recorded) | PASS (recorded); fresh run BLOCKED |
| B | Identity status retrieval | live read above | PASS |
| C | Credential issuance | tx `cea18545…925a1` (recorded) | PASS (recorded) |
| D | Credential verification | live `absent` read + unit tests | PASS (read path) |
| E | Credential expiration | unit tests only; time-dependent live case not run | PARTIAL |
| F | Credential revocation | tx `b657de37…0195` (recorded) | PASS (recorded) |
| G | Reputation signal submission | tx `cf8a69bb…90a3` and quorum txs (recorded) | PASS (recorded) |
| H | Two-of-three oracle quorum | deployed quorum is **2-of-2**, one operator is the admin | FAIL (requirement is 2-of-3 independent) |
| I | Reputation score calculation | live 637 matches formula | PASS |
| J | Stale signal rejection | source only; not deployed. Reference policies reject stale data | PARTIAL (client-side) |
| K | Dispute creation | method missing on deployed bytecode | BLOCKED |
| L | Dispute resolution | method missing on deployed bytecode | BLOCKED |
| M | Aggregator cross-contract reads | live profile | PASS |
| N | Freighter wallet signing | no Chrome, no extension | BLOCKED |
| O | Transaction submission | no wallet/key | BLOCKED |
| P | Transaction confirmation | no submission | BLOCKED |
| Q | Public profile verification | `/profile/<address>` recorded 2026-12-12; root re-checked 200 today | PASS (recorded) |
| R | External SDK integration | two reference apps, live reads | PASS |
| S | Backend API authentication | local container 401/401 | PASS (local) |
| T | Unauthorized operation rejection | local container 401/400 | PASS (local) |

No PASS above is based on a fabricated hash. Where a workflow needs a key or a
wallet, it is BLOCKED.

---

## 5. Explorer references for the recorded writes

These links were recorded earlier. They were not re-opened in this pass.

- Mint: <https://stellar.expert/explorer/testnet/tx/9ae08032e82842a5e0cc3ab2829bd16dbb206e0a4d7e38988116a6013d0678c8>
- Credential issue: <https://stellar.expert/explorer/testnet/tx/cea18545f4affd8af02f6c6431fad52a36248a14be71c513c23647a67a6925a1>
- Signal submission: <https://stellar.expert/explorer/testnet/tx/cf8a69bbe589d3881ef6bbe97945960e33c87bd29c9977a5da8df22a835590a3>
- Credential revoke: <https://stellar.expert/explorer/testnet/tx/b657de3772f29c1805c4988036be3f608811fddd9522e751bfb538f7651b0195>
- Token revoke: <https://stellar.expert/explorer/testnet/tx/6e07e50c9ae76c1f02d3b2c8bde3f7e0743fb22ba1b1fb2bf6edb75b5296c40c>

Full deployment and initialization hashes are in
`TESTNET_DEPLOYMENT_EVIDENCE.md`.

---

## 6. What is required for a full green run

1. Install Rust 1.100.1 and Stellar CLI 30.x; rebuild and compare WASM.
2. Fund a Testnet deployer/admin key; deploy source ABI v3.
3. Add three oracle keys and set `min_oracles = 2`; record provenance.
4. Add `ORACLE_SECRET` and `ADMIN_SECRET` to the test environment only.
5. Re-run the gated SDK integration suite and the write workflows.
6. Use Chrome with Freighter for N/O/P; record the Explorer receipt.

Until then, the deployed Testnet state is honest but incomplete, and this
report stays at the status shown above.
