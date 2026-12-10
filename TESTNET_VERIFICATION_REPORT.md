# Stellar Testnet Verification Report

**Network:** Stellar Testnet (`Test SDF Network ; September 2015`)  
**RPC URL:** `https://soroban-testnet.stellar.org`  
**Primary Deployer:** `GAU4HJ2WWN3ZABV5DNB4VUL3G5Y7VNH45JIYJMGYFQEEYPP5IXG4A4OT` (`audit-deployer`)

---

## 1. Hardened v2 & Governance Contract Deployments

| Contract | Contract ID | WASM Hash | Deploy Tx Hash |
|---|---|---|---|
| `multisig` | `CBTDACG5FTYUDMGFQ4E7WH25RYNYGEGOKVU4SKRFLOAVO5YJSX35UKF7` | `ec64bd98fe569604d51239e7550807c7106d9ef412e6ccff4e62c1851eb9ff91` | `e62ae186f359563807dace33db8a23ee3991ad8bf575ca8e27e2542dc8abba70` |
| `timelock-controller` | `CARXRUBFB6OBOVBNUTVVODIEGWURAUZ5REFLGCC4SDH4YCQVOXY7JBRD` | `9ab29b509bc52232600e5a8089cba9c20759de3d9913d9d51062cf592356548e` | `9fc6f69665d1a10e41a7e860aaacf3916bae989f84672e8c935b0c36e3be2950` |
| `soulbound-token` (v2) | `CBB7OB5VKY6YWJIRIRFCLXQYYF3O5TYIQPVVLMS22W4I7L4ZRDF52GK5` | `6899f7f8eb316e8ee8c00126fb8e90616ec3904d09abb22bcc72a9bb098a73ff` | `2857c39b93edc181417176122d777e2775132241dda049dbabe48267ca9ac255` |
| `credential-registry` (v2) | `CBUQIV7T32LAGCRHFHIW5JTFPUTHZGYWD5KIMJOEEY3SXLOJI462EZ6P` | `be4302861de1895a6a57760157c0b016526565adfd054b1664f4f5c8ecb66889` | `933151999cc88fef7136c4a2df63603dc7bd918574e90e81a50049091ac2fc59` |
| `reputation-score` (v2) | `CCDCWSW6HRPVOPS4WFVRXBSFOEI6WBUG7BE52PVW23ULRQZO7GJPLWFH` | `bc3d6326a1e420b8012e071469ff25563d3cfc6e475941b1e9bba2be2f912491` | `14a2f71080482c2b133d2e7e2db2d49bcb178dd90c78cf40801d981ae68490fd` |
| `identity-aggregator` (v2) | `CANOGHPCIZVTNT7TYBALVQLF5ZYCEXJCZGM6KNXKF2YQXU3ZMB6JYPFJ` | `99faefc776d2a5074f8cc1dc11fa5a1050e78cb56ec48a6df99588ffa6ccb15d` | `14d43cf83df357112d4932eb75af08ee9129b961ba99f1ab7b09c3050ad840ef` |

---

## 2. Live End-to-End Verification Transactions

| Step | Action | Transaction Hash / Output |
|---|---|---|
| 1 | `multisig::initialize` (2-of-3: `GAU4...`, `GARJ...`, `GDDN...`) | `29d69c41129de3f10ad5a94cc932b3f54157dd1b14e378a90ebfd51ae49a9666` |
| 2 | `timelock-controller::initialize` (`min_delay = 10s`) | `7596c53a2952bd3ae6f34d86691a9fc1e62757ed7baf81ec0f58fb04e1d295f8` |
| 3 | `soulbound-token::initialize` | `0d5e6af11600df51893c4642da782ae682a84d82a7ddca3f624801cceb4eb695` |
| 4 | `credential-registry::initialize` & `add_issuer` | `647043ff3df96413a1b21c30e98c6e4aaed5d4b6cb2fd16e1daaa30a1e071930`, `12b20206f94adbc25b64fd3a9d924fa7808232c0350054d0076f5de5892367dd` |
| 5 | `reputation-score::initialize`, 3 oracles (`audit-deployer`, `oracle-2`, `oracle-3`), `set_min_quorum(3)` | `529593517e497f7de42614935b7581fa903bb3ddee4c72ab1107bbde504f5837`, `9a2a003c...`, `93998a96...`, `755088e6...`, `196d9d4299064b90ad17a2bf72e0d20d293e858d14acdc62f22bb124279e75cb` |
| 6 | `identity-aggregator::initialize` | `680cba505ceb426dc8d100ec4e872e5b1fa84835683923dcb5b29fce9d619e38` |
| 7 | `soulbound-token::mint` | `4b327aacc2245cc0ac7b62df2b1712486d4bef02f3608f0365bfd1628ae9f75e` |
| 8 | `credential-registry::issue` (salted commitment `04ba6e7d...`) & `verify_commitment` | `7f009351a43ebb4a00aa239f6b23998e081a9e5bea014feb3ad2791269dc3265` (`verify_commitment = true`) |
| 9 | 3-Oracle Quorum `submit_signals` (`80,60,40,50,20`, `80,60,40,50,20`, outlier `100,100,100,100,100`) | `91510ceee6fc95a90596644005a6fa7ceaa052fe69267d78f526e8babfaa576b`, `156dcf7f1d4e3c39d4d52394e5b850924070e826220ead5acfe5312e7bcd66cc`, `2c1e013446543fff3199d9f06ba64b70fd06ab5500690c37f3099549bdb80397` |
| 10 | `identity-aggregator::profile` | `{"credential_count":1,"has_soulbound":true,"reputation_score":545}` (outlier filtered by median!) |
| 11 | `dispute_score` (`score=0`) & `resolve_dispute` (`score=545`) | `ed9497eb4bd8f50340c15452e3535db5b104aeb9f3247cb4632e8476b4a05785`, `dde07aba6ba3c1fb7e390e31a671d3faf01939c40e146404221d50e05b349539` |
| 12 | `multisig` 2-of-3 `propose` -> `approve` (`gov-signer-2`) -> `execute` | `3453edc039026bfc9a34cc0c65b6da9ff930cd58106b716a410fd4e7483d9360` (returned `min_quorum = 3`) |
| 13 | `timelock-controller` `schedule` -> wait 15s -> `execute`, and `cancel` | Execute tx: `a8a487858a130a38d4c14323ebfd3189ae305b1ebc165eeaed364b35f656b916`; Cancel tx: `4383601351d193c631fd4c55f82d67ab14d89cc64432cdd03e15bbb52a2c9e09` |
| 14 | Unauthorized `set_min_quorum` by `oracle-2` | Rejected (`Missing signing key for admin GAU4...`) |
