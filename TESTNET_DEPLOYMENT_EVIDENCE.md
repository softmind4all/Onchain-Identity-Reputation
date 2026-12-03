# Testnet Deployment Evidence

This document records the live deployment and end-to-end verification of the **Stellar Onchain Identity & Reputation** protocol on **Stellar Testnet** (`Test SDF Network ; September 2015`).

- **RPC URL:** `https://soroban-testnet.stellar.org`
- **Deployer / Test Account:** `GAU4HJ2WWN3ZABV5DNB4VUL3G5Y7VNH45JIYJMGYFQEEYPP5IXG4A4OT`

---

## Deployed Contracts

| Contract | Contract ID | WASM Hash | Deploy Tx Hash | Explorer |
|---|---|---|---|---|
| `soulbound-token` | `CB7O4Q6IVF6E3EGBQRVIXELWDJMSVNN2WHTTTI65JO7EV6ZX4UEUG4PL` | `412ec8e2b79556da0f928a8b9384f97014e010dbf964ff488b2ddfc8ef7e17c8` | `308c335e8f5c9be316b8fa6addbabed4b5b637161d5ed52971fe623a53ef60c0` | https://lab.stellar.org/r/testnet/contract/CB7O4Q6IVF6E3EGBQRVIXELWDJMSVNN2WHTTTI65JO7EV6ZX4UEUG4PL |
| `credential-registry` | `CDGXB7XSXPTXTORP2IEXA5XMH6EUDT2KT2Q3KHT3G4IIQT5JDWMHPIMR` | `ebd7adaa33f0923f4d511fc2ae85360fb738ed94ea41638163533dee243238ba` | `605ea3610b6b2cf369c81ed445d7c1a0190ef81208e2733c9c598815c1a61cc7` | https://lab.stellar.org/r/testnet/contract/CDGXB7XSXPTXTORP2IEXA5XMH6EUDT2KT2Q3KHT3G4IIQT5JDWMHPIMR |
| `reputation-score` | `CD3AMOMTQCWYGUDYCYK34HBL37IPKUD2ILMRGZGRNKOU7Q4AHCSSSXNZ` | `85567de8b9379265e82dcc7441705370e015d40cd873034598b88779f6e0048e` | `1808443c5710a63717df585d03248606bce53ece0e7e450fe87fde917107fa1c` | https://lab.stellar.org/r/testnet/contract/CD3AMOMTQCWYGUDYCYK34HBL37IPKUD2ILMRGZGRNKOU7Q4AHCSSSXNZ |
| `identity-aggregator` | `CBPOXWZDGCJOV32ZTH5BNXT3VPWUJKSG4C3T7SUDZUUH4QNICE63NVDQ` | `686c29d65e595801925567ddd9aeca7a7141dcfe5ec00ee214c2e2af24cbb537` | `bfdf66270ca5025695fff8e673aed311a39636581ea858b7827bdf616a3fc6e4` | https://lab.stellar.org/r/testnet/contract/CBPOXWZDGCJOV32ZTH5BNXT3VPWUJKSG4C3T7SUDZUUH4QNICE63NVDQ |

---

## Live End-to-End Workflow Transactions

| Step | Action | Transaction Hash | Result |
|---|---|---|---|
| 1 | `soulbound-token::initialize` | `6998f9ff844c95085ee45ba37e5573d50ba57bb97f813c8f91f7e192edbdc4e5` | Success |
| 2 | `credential-registry::initialize` | `773bc0d72e37ffc35519425b5e0df4469abe098b5bd0ebff1e9084c86615377b` | Success |
| 3 | `reputation-score::initialize` | `609005b0790bc7ad64fb5728e95f1436679a6002552e55a51a8f4854ad248a37` | Success |
| 4 | `identity-aggregator::initialize` | `4ab79c8ad410ba2972d5ee9ae99a9c058d0a063cc5094d97b215dca7da06708c` | Success |
| 5 | `credential-registry::add_issuer` | `3b8329aa6f102c302adb7a2302303caac0b57ca58a5db5e6ffdbc3bcadc08d71` | Success |
| 6 | `reputation-score::add_oracle` | `30538e73e1da5d05172df38c4e94eeda37bb9e17fc88abf7651a3bbef2b3bf2d` | Success |
| 7 | `soulbound-token::mint` (`ipfs://QmAuditIdentityTestnet`) | `cba0d17ca1ad8630b1ce73355e636519d33b196d6c92a61ac4992bc5ac8bc77c` | Success |
| 8 | `credential-registry::issue` (`KYC`) | `df5ab3141c2610755635e1b8582240eb44c98481e07527adb1f537ce1156bf1f` | Success (`verify` = `true`) |
| 9 | `credential-registry::issue` (`StellarDeveloper`) | `cec81b7c019270f4f5d7aaacde113df233e1eb7364dbf841528cdaff5e75dc76` | Success |
| 10 | `credential-registry::revoke` (`StellarDeveloper`) | `6e3fb578bda610f93ad24c558613b0f1387b380782be0b3ceb3276e3d28e381c` | Success (`verify` = `false`) |
| 11 | `reputation-score::submit_signals` (`80, 60, 40, 50, 20`) | `b0b87d2c34d6133dea2e3f2ebc74d031b45b559b1aa389c6822e36fe32b8105c` | Success (`score` = `545`) |
| 12 | `identity-aggregator::profile` (CLI + `@stellar-identity/sdk`) | Read-only simulation | `{"hasSoulbound":true,"reputationScore":545,"credentialCount":1}` |
