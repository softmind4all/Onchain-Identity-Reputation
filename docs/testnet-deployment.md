# Testnet Deployment Runbook and Evidence

> **Contract IDs below are Deployment 1 (2026-12-03).** The authoritative
> deployment is Deployment 2 (2026-12-13): see
> [`../TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md). This
> runbook still shows how to deploy; only the recorded IDs and dates are older.

> The **canonical** evidence record is
> [`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md). This
> file explains how the deployment was produced and tested; if the two disagree
> about a contract ID, transaction, or hash, the canonical file wins.

**Network:** Stellar Testnet
**Passphrase:** `Test SDF Network ; September 2015`
**RPC:** `https://soroban-testnet.stellar.org`
**Date:** 2026-12-03
**Tooling:** Stellar CLI 30.0.1, Soroban SDK 21.7.6, `wasm32v1-none` optimized builds

The deployment uses a throwaway Testnet admin key funded by Friendbot. No secret
key is stored in this repository or in this document.

**Admin address:** `GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY`

---

## Contracts

| Contract | Contract ID | WASM SHA-256 | Deploy tx | Init tx |
|---|---|---|---|---|
| soulbound-token | `CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY` | `4ea325843b38664e2af9e3b201e21c8683b98558adeac4a29f709620853f1dd6` | [`be012eb0…950f1`](https://stellar.expert/explorer/testnet/tx/be012eb03aaf58c845f3e6dac15ed130e0993c933acc64dc1eea24e9fcc950f1) | [`2b783452…2d9`](https://stellar.expert/explorer/testnet/tx/2b783452f127ca85c59053c573ba060038c1b9e5b61dcd750ece1faaf070c2d9) |
| credential-registry (v2) | `CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V` | `facccf91cf278e49546cd9e8dc9f232041dcbc931292b4d3e2666c2d8172b42c` | [`7f96fc08…b356a`](https://stellar.expert/explorer/testnet/tx/7f96fc08728c221a025a3ba4305a5d193982dadfdbe355439788ab9a039b356a) | [`287f9af7…d1c5b`](https://stellar.expert/explorer/testnet/tx/287f9af77316c0ea7021545b01c1ed7f7eef8a4a27c4ef061fdbac3f6d6d1c5b) |
| reputation-score (v3, quorum) | `CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2` | `2c5b1c363c9d2a6d0ae08326f0ed93b3b7eadfdc03620f66f4466a11bd11b88e` | [`8ca3d321…12c29`](https://stellar.expert/explorer/testnet/tx/8ca3d321581dc322a4d81236497a463ce83656827d5bb2824a4fb2b1cc412c29) | [`ac2f3ef6…92509`](https://stellar.expert/explorer/testnet/tx/ac2f3ef646747488d2754ee0b6b1b7b9cb020520c42faacaaca91f3ac6392509) |
| identity-aggregator | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` | `2542c540fdf24a334608743659911b83ac5289f594e4ad0550e5359c86f03e5c` | [`c7479fc4…4cd97`](https://stellar.expert/explorer/testnet/tx/c7479fc4c5515e858db513d6fb0c5d3c4db2aecf47e9b90908ec9b8299f4cd97) | [`83d1fe6e…9434`](https://stellar.expert/explorer/testnet/tx/83d1fe6e09c7616a723246094ce4e182a84c87c58a503ea4124946361f0b9434) |

## Live state re-verified (2026-12-04, read-only)

Reads against the public Testnet endpoints, no transactions submitted:

| Check | Result |
|---|---|
| Admin account `GB3OAG…MQINDY` | 1 signer (itself), master weight 1; thresholds 0/0/0 |
| `reputation-score` `min_oracles` | `2` |
| `reputation-score` oracles | `GB3OAG…MQINDY`, `GDOAP6DZ2UV4S3X2N6TMPAM32TCALEPQ25IOZYDDC6CJV23ORTWXLLEK` |
| `score(profile subject)` | `637` |
| `profile(profile subject)` | `{ hasSoulbound: false, reputationScore: 637, credentialCount: 0 }` |

Two findings that the deployment table above does not show:

- The admin is still a **single key**; the multisig migration has not been
  applied.
- **One of the two oracles is the admin account itself.** The two oracle
  addresses are not independent operators, and the admin key can submit
  reputation signals directly. Treat the quorum as 2-of-2 operated by this
  project, not as independent decentralization.

WASM upload transactions:

- soulbound-token: `01d8c7f3e97fe56f40983136b81c9b1d96b63f3b2f4ddb7bbeb390902a7bd152`
- reputation-score v3 (quorum): `31ff239a3cccad28adbb7eb8bbc44e1c63ba424d558a2827c5c94aeaa287adc9`
- identity-aggregator: `89e559d83cf861dc79754fbc7d04dd8ef9e8c0bef12ebbcfd24e931cbc836afb`
- credential-registry v2: `8f51c904f2c3631d62a8107bf779d4b2fe31e9faea968d2e87701d3ea140a92b`

The original reputation-score deployment
(`CCYQFLELCFSY4BO4INP2P42DV4RL5DQ73R2SQM6XDOBSMALMVDRJ4DEV`,
WASM `965b00899a4c6699e0bc54955f0decf4d970c63782c82bb7f660f7d4951571eb`)
was superseded after the multi-oracle quorum upgrade. The aggregator was
rotated to the v3 contract in tx
`bd502c8151106b3c7a2939efa48e1a2a92ee29e4a553f2017c50fd9675445e73`.

The first credential-registry deployment
(`CBSD3IHI7SXD2MR2SOV6FBBCCV4XV45AWIIEAAN4YNKDCWIOE3I3PO6J`,
deploy tx `d4392884818c1c1f0fde1cb84b23aa4287412852f7950320ef02a2ed6c33557d`)
was superseded after the expired-credential counting fix. The aggregator's
credential reference was rotated to v2 in tx
`10d6e28e219f2c9a06fc6fe432cfe9670859cf27891d34cee0ca12cf7c0c928f`.

---

## End-to-end workflow

Run through the SDK against the deployed contracts:

`mint → issue → verify → submit_signals → profile → revoke credential → revoke token`

| Step | Transaction hash |
|---|---|
| Register identity (`mint`) | [`9ae08032…678c8`](https://stellar.expert/explorer/testnet/tx/9ae08032e82842a5e0cc3ab2829bd16dbb206e0a4d7e38988116a6013d0678c8) |
| Issue KYC credential | [`cea18545…925a1`](https://stellar.expert/explorer/testnet/tx/cea18545f4affd8af02f6c6431fad52a36248a14be71c513c23647a67a6925a1) |
| Submit reputation signals | [`cf8a69bb…90a3`](https://stellar.expert/explorer/testnet/tx/cf8a69bbe589d3881ef6bbe97945960e33c87bd29c9977a5da8df22a835590a3) |
| Revoke credential | [`b657de37…0195`](https://stellar.expert/explorer/testnet/tx/b657de3772f29c1805c4988036be3f608811fddd9522e751bfb538f7651b0195) |
| Revoke soulbound token | [`6e07e50c…c40c`](https://stellar.expert/explorer/testnet/tx/6e07e50c9ae76c1f02d3b2c8bde3f7e0743fb22ba1b1fb2bf6edb75b5296c40c) |

Subject: `GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX`

This core lifecycle ran against reputation v2 with one oracle. Signals:
transaction volume 100, credentials 100, governance 0, account age 50, DeFi 25.
Expected and observed score:

```text
(100*250 + 100*300 + 0*150 + 50*150 + 25*150) / 100 = 662
```

Aggregated profile before revocation:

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

The score remained 662 because reputation signals are oracle-fed and are not
automatically recomputed when a credential is revoked. This is a protocol design
property, not a bug masked by the test.

---

## Multi-oracle quorum upgrade

Reputation v3 stores each oracle's submission separately and returns the median
of each signal across the authorized oracle set. The admin configured a 2-of-2
quorum and two oracle addresses:

- oracle 1: `GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY` (admin)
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
credentials 100, governance 0, account age 50, DeFi 25. The on-chain median was:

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

Median score:

```text
(90*250 + 100*300 + 0*150 + 50*150 + 25*150) / 100 = 637
```

The aggregator now returns:

```json
{
  "subject": "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
  "has_soulbound": false,
  "reputation_score": 637,
  "credential_count": 0
}
```

---

## Reproduce

```bash
# Build the current contracts
stellar contract build

# Configure a 2-of-3 admin first; the deploy script needs ADMIN_SIGNER_1/
# ADMIN_SIGNER_2 to authorize initialization.
ADMIN_IDENTITY=my-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
./scripts/setup-multisig-admin.sh

# Deploy and initialize all four contracts fail-fast.
ADMIN_ADDRESS=G... \
DEPLOYER=my-admin \
ADMIN_SIGNER_1=signer-1 ADMIN_SIGNER_2=signer-2 \
./scripts/deploy-testnet.sh

# Then run the SDK integration test:
cd sdk
npm ci
npm run build
STELLAR_IDENTITY_E2E=1 \
E2E_INITIALIZE=0 \
STELLAR_ADMIN_SECRET=... \
SOULBOUND_CONTRACT=... \
CREDENTIAL_CONTRACT=... \
REPUTATION_CONTRACT=... \
AGGREGATOR_CONTRACT=... \
npm test -- --runInBand src/__tests__/testnet.integration.test.ts
```

The SDK integration test is skipped unless `STELLAR_IDENTITY_E2E=1`, so normal
local test runs do not require network access or secrets.

---

## Re-verification (2026-12-07, read-only)

Reviewed commit: `6c056e17c13e7d2cc6122d4dbe910275c8a4f924`.

Horizon was queried for the documented admin account. No transaction was
submitted and no state was changed.

| Check | Observed |
|---|---|
| `GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY` signers | **1** (`GB3OAGVM…`, weight 1) |
| thresholds | `low 0 / med 0 / high 0` |
| conclusion | The admin is still a **single key**. The documented 2-of-3 migration has **not** been applied. Every privileged call to all four contracts therefore needs one signature. |

This confirms the P0 finding in [`PRODUCTION_READINESS.md`](../PRODUCTION_READINESS.md)
and [`docs/audit.md`](./audit.md). The oracle set recorded above is unchanged:
both oracles are project-controlled and one is the admin address, so the 2-of-2
quorum is **not** independent.

Not verified in this pass (no Stellar CLI or admin key): current `min_oracles`,
the oracle set, and live scores. The 2026-12-04 values remain the latest
recorded reads and should be re-read before any migration is scheduled.

### Source vs. deployed bytecode

The deployed WASM hashes in the table above cannot be reproduced from this
commit with the tools available here: `stellar contract build` (the optimizer
that produced them) was not installed, and byte-identical output also depends
on the exact CLI/optimizer version. Treat the hashes as a record of what was
deployed, not as a proof that the current source compiles to them. In
particular, the source now contains `transfer_admin` on all four contracts,
while the live soulbound, credential and aggregator bytecode predates it. The
source is **ahead of** the live deployment; fixes in this repository do not
affect the running contracts until a redeploy is approved.
