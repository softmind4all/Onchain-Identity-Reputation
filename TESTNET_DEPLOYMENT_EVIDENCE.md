# Testnet Deployment Evidence

This is the **canonical** evidence record for the Stellar Testnet deployment.
The detailed runbook is [`docs/testnet-deployment.md`](docs/testnet-deployment.md);
that file explains how to reproduce and test, while this file records what is
deployed. If the two ever disagree about a contract ID, transaction, or hash,
**this file wins** and the other should be corrected.

It records only public data: contract IDs, transaction hashes, and WASM hashes.
**No secret key, seed phrase, or API key appears in this repository.**

| Field | Value |
|---|---|
| Network | Stellar Testnet |
| Network passphrase | `Test SDF Network ; September 2015` |
| Soroban RPC | `https://soroban-testnet.stellar.org` |
| Horizon | `https://horizon-testnet.stellar.org` |
| Deployment date | 2026-12-03 |
| Stellar CLI | 30.0.1 |
| Soroban SDK | 21.7.6 |
| WASM target | `wasm32v1-none`, optimized release profile |

> **Source/deployment gap (2026-12-11):** the repository now contains
> reputation ABI v3 (oracle provenance, dispute window). The deployed bytecode
> below predates it and has **not** been redeployed. No new Testnet
> transactions were executed in the 2026-12-11 hardening pass; all figures
> below remain the 2026-12-03 deployment.

The deployment used a throwaway Testnet admin key funded by Friendbot.

**Admin address (public key only):**
`GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY`

---

## Deployed contracts

| Contract | Contract ID | WASM SHA-256 |
|---|---|---|
| soulbound-token | `CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY` | `4ea325843b38664e2af9e3b201e21c8683b98558adeac4a29f709620853f1dd6` |
| credential-registry (v2) | `CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V` | `facccf91cf278e49546cd9e8dc9f232041dcbc931292b4d3e2666c2d8172b42c` |
| reputation-score (v3, quorum) | `CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2` | `2c5b1c363c9d2a6d0ae08326f0ed93b3b7eadfdc03620f66f4466a11bd11b88e` |
| identity-aggregator | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` | `2542c540fdf24a334608743659911b83ac5289f594e4ad0550e5359c86f03e5c` |

### Deployment and initialization transactions

| Contract | Deploy tx | Init tx |
|---|---|---|
| soulbound-token | [`be012eb0…950f1`](https://stellar.expert/explorer/testnet/tx/be012eb03aaf58c845f3e6dac15ed130e0993c933acc64dc1eea24e9fcc950f1) | [`2b783452…2d9`](https://stellar.expert/explorer/testnet/tx/2b783452f127ca85c59053c573ba060038c1b9e5b61dcd750ece1faaf070c2d9) |
| credential-registry (v2) | [`7f96fc08…b356a`](https://stellar.expert/explorer/testnet/tx/7f96fc08728c221a025a3ba4305a5d193982dadfdbe355439788ab9a039b356a) | [`287f9af7…d1c5b`](https://stellar.expert/explorer/testnet/tx/287f9af77316c0ea7021545b01c1ed7f7eef8a4a27c4ef061fdbac3f6d6d1c5b) |
| reputation-score (v3) | [`8ca3d321…12c29`](https://stellar.expert/explorer/testnet/tx/8ca3d321581dc322a4d81236497a463ce83656827d5bb2824a4fb2b1cc412c29) | [`ac2f3ef6…92509`](https://stellar.expert/explorer/testnet/tx/ac2f3ef646747488d2754ee0b6b1b7b9cb020520c42faacaaca91f3ac6392509) |
| identity-aggregator | [`c7479fc4…4cd97`](https://stellar.expert/explorer/testnet/tx/c7479fc4c5515e858db513d6fb0c5d3c4db2aecf47e9b90908ec9b8299f4cd97) | [`83d1fe6e…9434`](https://stellar.expert/explorer/testnet/tx/83d1fe6e09c7616a723246094ce4e182a84c87c58a503ea4124946361f0b9434) |

### WASM upload transactions

- soulbound-token: `01d8c7f3e97fe56f40983136b81c9b1d96b63f3b2f4ddb7bbeb390902a7bd152`
- reputation-score v3 (quorum): `31ff239a3cccad28adbb7eb8bbc44e1c63ba424d558a2827c5c94aeaa287adc9`
- identity-aggregator: `89e559d83cf861dc79754fbc7d04dd8ef9e8c0bef12ebbcfd24e931cbc836afb`
- credential-registry v2: `8f51c904f2c3631d62a8107bf779d4b2fe31e9faea968d2e87701d3ea140a92b`

### Superseded deployments

| Contract | Contract ID | Reason superseded |
|---|---|---|
| reputation-score (v2) | `CCYQFLELCFSY4BO4INP2P42DV4RL5DQ73R2SQM6XDOBSMALMVDRJ4DEV` | Multi-oracle quorum upgrade |
| credential-registry (v1) | `CBSD3IHI7SXD2MR2SOV6FBBCCV4XV45AWIIEAAN4YNKDCWIOE3I3PO6J` | Expired-credential counting fix |

The aggregator was rotated to reputation v3 in tx
`bd502c8151106b3c7a2939efa48e1a2a92ee29e4a553f2017c50fd9675445e73` and to
credential-registry v2 in tx
`10d6e28e219f2c9a06fc6fe432cfe9670859cf27891d34cee0ca12cf7c0c928f`.

These Testnet contracts are **preserved as deployed**. No contract was replaced
as part of the documentation and dependency work recorded here.

---

## Re-verification (2026-12-07, read-only)

Reviewed commit: `fb1341f7b38cde2b01ce9b5eeeb7b0e8f51a6028`. No transaction was
submitted and no Testnet state was changed.

| Check | Observed |
|---|---|
| Four contract IDs | all resolve on the public Testnet contract index |
| Contract creators | all four recorded as `GB3OAGVM…MQINDY` (the documented admin) |
| Deploy tx `be012eb0…950f1` | HTTP 200, `successful: true`, ledger 6059155 |
| Deploy tx `8ca3d321…12c29` | HTTP 200, `successful: true`, ledger 6059493 |
| Deploy tx `c7479fc4…4cd97` | HTTP 200, `successful: true`, ledger 6059161 |
| Admin signers | **1** (`GB3OAGVM…`, weight 1) |
| Admin thresholds | `low 0 / med 0 / high 0` |

Conclusion: the deployment evidence is real and the contracts exist, but the
live admin is still a **single key**. The 2-of-3 migration and timelock have
**not** been applied. This is the top remaining Testnet risk; see
[`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md) A-01.

## Source versus deployed bytecode (2026-12-07)

The repository source is now **ahead of** the deployed contracts:

- `reputation-score` source is **v2** (`max_signal_age`, `version()`); the live
  contract is v3 quorum without signal-age expiry.
- `soulbound-token`, `credential-registry` and `identity-aggregator` source now
  includes `transfer_admin`; their live bytecode predates it.
- A fresh `cargo build --target wasm32v1-none --release` produces five wasm
  artifacts locally, but their hashes are not expected to match the deployed
  hashes (different source and optimizer). The hashes above remain the record of
  what is deployed, not of the current source.

No redeploy was performed. The deployed contracts are preserved as deployed.

## End-to-end lifecycle

The workflow was executed through the SDK against the deployed contracts:

`mint → issue → verify → submit_signals → profile → revoke credential → revoke token`

| Step | Transaction hash |
|---|---|
| Register identity (`mint`) | [`9ae08032…678c8`](https://stellar.expert/explorer/testnet/tx/9ae08032e82842a5e0cc3ab2829bd16dbb206e0a4d7e38988116a6013d0678c8) |
| Issue KYC credential | [`cea18545…925a1`](https://stellar.expert/explorer/testnet/tx/cea18545f4affd8af02f6c6431fad52a36248a14be71c513c23647a67a6925a1) |
| Submit reputation signals | [`cf8a69bb…90a3`](https://stellar.expert/explorer/testnet/tx/cf8a69bbe589d3881ef6bbe97945960e33c87bd29c9977a5da8df22a835590a3) |
| Revoke credential | [`b657de37…0195`](https://stellar.expert/explorer/testnet/tx/b657de3772f29c1805c4988036be3f608811fddd9522e751bfb538f7651b0195) |
| Revoke soulbound token | [`6e07e50c…c40c`](https://stellar.expert/explorer/testnet/tx/6e07e50c9ae76c1f02d3b2c8bde3f7e0743fb22ba1b1fb2bf6edb75b5296c40c) |

Subject:
`GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX`

### Single-oracle lifecycle result (reputation v2)

Signals: transaction volume 100, credentials 100, governance 0, account age 50,
DeFi 25.

```text
(100*250 + 100*300 + 0*150 + 50*150 + 25*150) / 100 = 662
```

Before revocation:

```json
{
  "subject": "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
  "hasSoulbound": true,
  "reputationScore": 662,
  "credentialCount": 1
}
```

After revocation (against v2):

```json
{
  "subject": "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
  "hasSoulbound": false,
  "reputationScore": 662,
  "credentialCount": 0
}
```

The score stayed at 662 because reputation signals are oracle-fed and are not
recomputed on chain when a credential is revoked. This is intended behavior; the
oracle must submit refreshed signals.

---

## Multi-oracle quorum upgrade

reputation-score v3 stores each oracle's latest submission separately and
returns the per-signal median across the authorized oracle set, subject to
`min_oracles`.

Operators:

- oracle 1: `GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY`
- oracle 2: `GDOAP6DZ2UV4S3X2N6TMPAM32TCALEPQ25IOZYDDC6CJV23ORTWXLLEK`

| Step | Transaction |
|---|---|
| Add oracle 1 | [`f7f0104c…a2114`](https://stellar.expert/explorer/testnet/tx/f7f0104cc3fdfd99752e33f9a480eb670aca8208d226c7e2c78f0fe5500a2114) |
| Add oracle 2 | [`d58ed77f…a52ab`](https://stellar.expert/explorer/testnet/tx/d58ed77feea1658413f82facaeea92f0b4c34ad46100ff8c9c64796b990a52ab) |
| Set quorum to 2 | [`53015546…ce589`](https://stellar.expert/explorer/testnet/tx/53015546f3fde262caceab36c0e405e30413f3c23a56d4cf135630f9668ce589) |
| Oracle 1 submits | [`9aa8b788…bfef2`](https://stellar.expert/explorer/testnet/tx/9aa8b788eba2352ab02e3cacee4aa80c4a8f7cb1d32dc81026535dbf412bfef2) |
| Oracle 2 submits | [`7e0dee0e…90a0`](https://stellar.expert/explorer/testnet/tx/7e0dee0e0c0df18c44c3735464ab268741a41d1c4242fcb6d44c3618a0ca90a0) |
| Aggregator rotates to v3 | [`bd502c81…45e73`](https://stellar.expert/explorer/testnet/tx/bd502c8151106b3c7a2939efa48e1a2a92ee29e4a553f2017c50fd9675445e73) |

Oracle 1 submitted tx volume 100; oracle 2 submitted 80. Both submitted
credentials 100, governance 0, account age 50, DeFi 25.

On-chain medians:

```json
{
  "tx_volume": 90,
  "credential_count": 100,
  "governance_votes": 0,
  "account_age_days": 50,
  "defi_interactions": 25,
  "oracle_count": 2,
  "updated_at": 1796321172
}
```

```text
(90*250 + 100*300 + 0*150 + 50*150 + 25*150) / 100 = 637
```

Aggregated profile at the end of the run:

```json
{
  "subject": "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
  "has_soulbound": false,
  "reputation_score": 637,
  "credential_count": 0
}
```

---

## Admin hardening runbook exercised

A throwaway 2-of-3 admin was created with thresholds 2/2/2 and master weight 0
using [`scripts/setup-multisig-admin.sh`](scripts/setup-multisig-admin.sh). A
2-signer transaction was accepted. `scripts/deploy-testnet.sh` then deployed and
initialized a fresh four-contract stack using that multisig admin as the
initialization source. See [`docs/multisig-admin.md`](docs/multisig-admin.md).

The live Testnet contracts listed above are still controlled by the single
Testnet admin key; the multisig run was a separate stack.

[`scripts/migrate-admin-to-multisig.sh`](scripts/migrate-admin-to-multisig.sh)
implements the live migration in two stages: add three signers while the master
key still works, then disable the master key and set 2/2/2 after
`TIMELOCK_SECONDS`. It has **not been executed against the live admin** — that
needs the current admin secret and the Stellar CLI. When it runs, record both
stage transaction hashes and the final Horizon signer set here.

## Live migration attempt (2026-12-04) — blocked, no transactions

An execution attempt was made locally. Preflight results:

| Requirement | Result |
|---|---|
| `stellar` CLI | **not installed** |
| `ADMIN_IDENTITY` / `ADMIN_SECRET` / `SIGNER_1..3` | **unset** |
| `~/.config/stellar` key store | **absent** |
| `deployments/admin-multisig.state` | **absent** |
| `.env` with secrets | **absent** (only `app/.env.example`) |
| GitHub Actions secrets | not readable by the local token (HTTP 403) |

**No transaction was built, signed, or submitted.** The live admin remains one
signer with thresholds 0/0/0. The oracle set was not changed and the timelock
was not deployed.

To execute, the key holders must provide a funded current-admin identity, three
distinct signer public keys, the Stellar CLI, and a separate oracle operator
identity. The ordered procedure is in
[`docs/multisig-admin.md`](docs/multisig-admin.md): `add-signers` → replace the
admin-address oracle → wait out `TIMELOCK_SECONDS` → `finalize` → `verify`.

### Critical ordering

Do **not** finalize before replacing the admin-address oracle. After 2-of-3 is
active, a transaction sourced from the admin account needs two signatures, so
the single-key backend can no longer submit as that oracle or call the admin
endpoints. With `min_oracles = 2`, the score then drops to 0.

## Timelock controller (not deployed)

[`contracts/timelock-controller`](contracts/timelock-controller) is implemented
and tested (14 tests, including a cross-contract test that proves the contract
address satisfies a target's `admin.require_auth()`). It has **not been
deployed** and no live contract has been handed over to it.

[`scripts/migrate-to-timelock.sh`](scripts/migrate-to-timelock.sh) implements
the deploy, handover, schedule, execute, cancel and verify stages.
[`docs/timelock-controller.md`](docs/timelock-controller.md) contains the
redeploy and state-migration plan. When it runs, record here:

- timelock contract id, deploy and `initialize` transaction hashes;
- each `transfer_admin` handover hash and the contract it applies to;
- the state export checksum and ledger range;
- every scheduled operation id, target/function, and `execute` hash;
- the final `migrate-to-timelock.sh verify` output.

---

## Reproduce

```bash
# 1. Build the current contracts
cargo build --workspace --target wasm32v1-none --release
# or, with the Stellar CLI installed:
stellar contract build

# 2. Configure a multisig admin
ADMIN_IDENTITY=my-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
./scripts/setup-multisig-admin.sh

# 3. Deploy and initialize all four contracts, fail-fast
ADMIN_ADDRESS=G... \
DEPLOYER=my-admin \
ADMIN_SIGNER_1=signer-1 ADMIN_SIGNER_2=signer-2 \
./scripts/deploy-testnet.sh

# 4. Run the gated Testnet integration test
cd sdk
npm ci && npm run build
STELLAR_IDENTITY_E2E=1 \
E2E_INITIALIZE=0 \
STELLAR_ADMIN_SECRET=... \
SOULBOUND_CONTRACT=... \
CREDENTIAL_CONTRACT=... \
REPUTATION_CONTRACT=... \
AGGREGATOR_CONTRACT=... \
npm test -- --runInBand src/__tests__/testnet.integration.test.ts
```

The integration test is skipped unless `STELLAR_IDENTITY_E2E=1`, so normal test
runs need no network access or secrets.

---

## Caveats

- These are **Testnet** contracts. Nothing here is a Mainnet deployment.
- The contracts have not had an independent security audit.
- The live Testnet admin is still a single key; the multisig stack is separate.
- The timelock controller is implemented but not deployed, so no live admin
  action currently has an on-chain delay.
- The two oracles in the quorum run were operated from this project; this is
  not yet independent oracle decentralization.
- WASM hashes above are from the 2026-12-03 deployment and are not re-derived by
  the dependency and documentation work in this change set.
- The current source includes changes not present in the live bytecode (scoring
  v2, `transfer_admin`, the expired-credential replacement rule and aggregator
  events). Those take effect only after an approved redeploy.
- The 2026-12-07 re-verification was read-only: contract existence, creator,
  three deploy transactions and the admin signer set. It did **not** re-read
  `min_oracles`, the oracle set, or live scores.

## Re-check 2026-12-13 (read-only)

No transaction was submitted. No contract, ID or historical record above was
changed.

| Check | Observed |
|---|---|
| Four WASM hashes vs this file | 4/4 match (`scripts/verify-testnet-evidence.sh`) |
| Live score for the documented subject | 637 |
| Live signals | tx 90, credentials 100, governance 0, age 50, DeFi 25 |
| Live oracle set | 2 addresses, `min_oracles` 2, 2 submissions |
| Aggregator profile | `hasSoulbound:false`, `reputationScore:637`, `credentialCount:0` |
| `version()`, `dispute()`, `dispute_window()`, `max_signal_age()` | fail with `Error(WasmVm, MissingValue)` |
| Admin posture | not re-checked in this pass; last read-only result is 2026-12-07 (1 signer, 0/0/0) |

The missing methods confirm that the deployed reputation bytecode still
predates source ABI v3. No redeploy was attempted: this environment has no Rust
toolchain, no Stellar CLI and no funded Testnet signing credentials.
