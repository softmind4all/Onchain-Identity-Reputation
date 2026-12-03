# Testnet Deployment Evidence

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
| reputation-score | `CCYQFLELCFSY4BO4INP2P42DV4RL5DQ73R2SQM6XDOBSMALMVDRJ4DEV` | `965b00899a4c6699e0bc54955f0decf4d970c63782c82bb7f660f7d4951571eb` | [`f567348d…b49f`](https://stellar.expert/explorer/testnet/tx/f567348d14f48e1b90dddc0de570c72b00c320628cd2e4d3e64de92a7635b49f) | [`d1971bb5…e7b7`](https://stellar.expert/explorer/testnet/tx/d1971bb5de140b12eaa466d592905b570f34616025556bd0d4c6271322b7e7b7) |
| identity-aggregator | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` | `2542c540fdf24a334608743659911b83ac5289f594e4ad0550e5359c86f03e5c` | [`c7479fc4…4cd97`](https://stellar.expert/explorer/testnet/tx/c7479fc4c5515e858db513d6fb0c5d3c4db2aecf47e9b90908ec9b8299f4cd97) | [`83d1fe6e…9434`](https://stellar.expert/explorer/testnet/tx/83d1fe6e09c7616a723246094ce4e182a84c87c58a503ea4124946361f0b9434) |

WASM upload transactions:

- soulbound-token: `01d8c7f3e97fe56f40983136b81c9b1d96b63f3b2f4ddb7bbeb390902a7bd152`
- reputation-score: `6aa729efaf96da68745d1ff43041ed381163a5f2a628fd2685868567a7d98049`
- identity-aggregator: `89e559d83cf861dc79754fbc7d04dd8ef9e8c0bef12ebbcfd24e931cbc836afb`
- credential-registry v2: `8f51c904f2c3631d62a8107bf779d4b2fe31e9faea968d2e87701d3ea140a92b`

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

Signals submitted: transaction volume 100, credentials 100, governance 0,
account age 50, DeFi 25. Expected and observed score:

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

After revocation:

```json
{
  "subject": "GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX",
  "hasSoulbound": false,
  "reputationScore": 662,
  "credentialCount": 0
}
```

The score remains 662 because reputation signals are oracle-fed and are not
automatically recomputed when a credential is revoked. The oracle must submit
updated signals. This is documented as a protocol design property, not a bug
masked by the test.

---

## Reproduce

```bash
# Build the current contracts
stellar contract build

# Deploy (fresh Testnet identity required)
stellar keys generate my-admin --network testnet --fund
stellar contract deploy --wasm target/wasm32v1-none/release/soulbound_token.wasm \
  --source-account my-admin --network testnet --alias soulbound
# ... repeat for credential_registry, reputation_score, identity_aggregator

# Initialize through CLI or the SDK, then run:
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
