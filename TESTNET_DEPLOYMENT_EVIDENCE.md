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
| Deployment dates | Initial 2026-12-03; latest live Deployment 3 and validation Deployment 4 on 2026-12-14 |
| Stellar CLI | 30.0.1 |
| Soroban SDK | 21.7.6 |
| WASM target | `wasm32v1-none`, optimized release profile |

> **Source/deployment versions:** current source contains reputation ABI v4
> (live credential-registry cap, correction records). **Deployment 3** is the
> live hosted deployment on reputation v3 (provenance, dispute window; no
> credential-registry binding). **Deployment 4** is a fresh single-admin validation
> deployment on reputation v4 from current source. Earlier **Deployment 1** and
> **Deployment 2** sections below are historical and unchanged; no hosted
> service points at them.

## Deployment 3 — 2026-12-14 (current)

This is the current live hosted deployment. It includes recovery, credential
renewal and issuer suspension on credential/soulbound ABI v2 and reputation ABI
v3 (current source adds reputation v4, which is deployed on validation
Deployment 4). The admin is a real 2-of-3 Stellar account, and the timelock
contract holds every contract admin.

| Field | Value |
|---|---|
| Admin account | `GBRHEICEHVE5UXHBTVPGXAFUK3ZY4DU5LGJF2LUPNT574SKH7O2S236W` |
| Admin posture | 3 signers at weight 1, master weight 0, thresholds low/med/high = 2/2/2 |
| Signers | `GBGHGO7PK5LSJY3KTJSK6TSGQH5CIJAE7TZGI4IUALY2H5KT2TZGVBBD`, `GD7TWYJVEBGH4MPIVVK6WDVHBFQEDRTJQEXAU223AH3IUFCGTUKI2N5Z`, `GDXFOOLKL6KFTJHJFZZVBJ4KB3XBRDA7BAOUXDAIOKCSA7DG6N4ARYEL` |
| Deployer / creator | `GAPZJAWRLG7W6KBWI2QFZHXY4XUHG3SYNNI7FW3T3LKF6YDAJMGIIF34` |
| Timelock delay | 86400 seconds (24 hours) |
| Oracles | `GAPZJAWRLG7W6KBWI2QFZHXY4XUHG3SYNNI7FW3T3LKF6YDAJMGIIF34`, `GDXFOOLKL6KFTJHJFZZVBJ4KB3XBRDA7BAOUXDAIOKCSA7DG6N4ARYEL` (project-run, quorum 2) |

| Contract | Contract ID | On-chain wasm SHA-256 | Create tx |
|---|---|---|---|
| soulbound-token | `CAFPJ3L23BCNMZNA34K6YJDT5Y7DND5K3ZSMXTHRIS4LO77OLOXS7H2T` | `e6467e62d655a95f684411785a6cfd24960b987a10654cd8c216289cd800a275` | `66942e5c3464d581964fdf5b00285608aa5f5632bb0a2e612412e98d0d7c4598` |
| credential-registry | `CCKLYDJPO6Q5B4SNPDPIF7ON3ZDUUBAEF3STQ6RE5IZMDFZMKEUM2OAG` | `23028ea6408a3d45ffb34b503d4fe631cbf70f1055554f6039aab4393a4e4156` | `7a3ab7235acbcd180128a37f5cb0884a9ed729d4811166dcadd0da31b73c8615` |
| reputation-score | `CDPEJ4PEGXZVPTCPTBLKDYWLOGKQFA4VJFG5NGXQML6WYUMS7XGGGDWW` | `3ad5fb4c4e93e7530efbfe6bf3aef9e67f417bb79fc89b42c3edab77ccea996d` | `18765dae59098771166a0ecccfe886fee6a3703ec1b88fb7f508476cc10a96bb` |
| identity-aggregator | `CBYLHODKGQ7GZMHGGSVKXVRG2C5V7P6L4QXMGZOF2UIY22KUGWJVMCJB` | `8ef723918b8bcd613d8543e5ee6c16449e5620ed183514ea5a2d764099c5f971` | `011fa43b970786d621ca4e4bad2ff07b1b474238764b13123f8256226b9fd9e4` |
| timelock-controller | `CDDQPJV5Q6J6VQLUCXHHEOOOUAB34DL55T3SOBVUXEKNKZZRJPCC4YLN` | `cb250570cd618f86c703224f468055f551400dcbfd8cc6aab4955f097d60577c` | `8a877d10dc2a0c93e869dcfacf3ae2fe30006ce42586168b0006be7823241944` |

Timelock wasm upload: `b983ab407e81ad3d9a34f72b476f26bb6210b27b3bee98a17aebfe28a4d7ae8e`.

The timelock wasm hash differs from `contracts/wasm-manifest.json` because
`stellar contract deploy` does not apply the manifest's path remap. Both are
recorded, and neither is edited to match the other.

### Initialization and admin transactions

All of these are signed by two of the three admin signers.

| Action | Transaction |
|---|---|
| Initialize soulbound-token | `d526835946354d2091f816dd87520cdeba0173a58cccedabe9045287f467c971` |
| Initialize credential-registry | `fcfbdbc0e4d890948c20d5718a279d6b2302594bb89bf5156c87e7a3201b7285` |
| Initialize reputation-score | `7b4902481a8e7d238987bb50abe54f62803eadc8bdf7bd8d2ecf586d90acf570` |
| Initialize identity-aggregator | `9803d0e4f9e2df75952be688aff76d4488057cc56aaeb219b77cd48b8b566f16` |
| Initialize timelock | `2c61217aded158ee620be2a552b3a3784143b174d849b699226abf6af383b2c5` |
| Add oracle A | `6c8757323611d11ca10e8439c16e45068fbf1000fdb795acae8eaad9e905bda9` |
| Add oracle B | `89efccafcdb2fb611c76072168bf5daaf9c1deb8c98ef365be2f153c8e5c57d4` |
| Set quorum to 2 | `9132d1f6f374f48bf6add218204b8dc2841d1557a2b8940f3b0b766cf7c61d1d` |
| Record provenance A | `f8674e902464710dd672e2ab0595ebc0b4147d27087b2e287af1fde953a1d731` |
| Record provenance B | `a13fc4327a9aa655b6fb3678f2440379666d721ed7d7e933e252e1aec41d3474` |
| Hand over soulbound-token to timelock | `378029fbf9ec96279128b891a909c9fb034e15f7fc5b371a57fa252e5a6b570a` |
| Hand over credential-registry to timelock | `fc128fad2054e34a1d70be8a47540d25e9c345178e7f7bc87b00039c1e3ccb57` |
| Hand over reputation-score to timelock | `6c91e5154a63c47361652880a49da3eb9d93d45f904a4eb73be735f3f812174f` |
| Hand over identity-aggregator to timelock | `ee78041cc1e8062813ec6aa7f7a65aecf3a5581b280dbeb04b597e3541cb5e0f` |

Admin multisig setup transactions: `b1ae19ef90b190b2e04ede805066a2f0f086b81402fb310509720e4301f94f74`,
`5891e06ad44928ad79e6aaed0c07854352aecfc6c04b0421e97b5a2bde878bd6`,
`18117537ef7edde0e00ae0bf88864d030321b77224051d48f4a96dd3cf358306`,
`bd2ec3cc007b0b28df9b5e8b4f6e7213d4c62b88dfbdfbefa368da04eb668554`.

Oracle write path: `3ef45719230a76b8f34a355e35a6e8296488eb21ad2907b2266e6763010a3766`
(deployer) and `a659e1615e565f9fd21b71cc8f5e7a57df96f694c3d6880331ae9d34b9348627`
(signer3). The resulting score is 310 from two fresh submissions.

Verification:

```bash
./scripts/verify-testnet-evidence.sh   # 5/5 contracts
./scripts/check-admin-posture.sh       # 3 signers, 2/2/2, master weight 0
ADMIN_ADDRESS=GBRHEIC…236W ./scripts/check-admin-posture.sh --require 2
cd sdk && node scripts/verify-testnet-reads.mjs <subject>   # 11/11 reads
```

**Key custody warning:** the three signer keys were generated in the
implementation workspace for this Testnet run. They are not independent
custody. Move each key to a separate holder or machine before calling this
governance decentralized, and rotate them before Mainnet. Earlier deployments
are kept below as history.

The deployment used a throwaway Testnet admin key funded by Friendbot.

**Admin address (public key only):**
`GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY`

---

## Deployment 4 — 2026-12-14 (single-admin validation deployment)

**This is not the live hosted deployment and is not governance-equivalent to
Deployment 3.** It is a fresh Testnet deployment from current source created to
run the complete lifecycle drill (`IDENTITY_LIFECYCLE_EVIDENCE.md`) and the
external lending integration (`EXTERNAL_ECOSYSTEM_INTEGRATION.md`) without
needing the unavailable Deployment 3 signer keys. The existing hosted Vercel
and Render services continue to serve Deployment 3.

| Field | Value |
|---|---|
| Admin account | `GA6IVKFZXRQ4AH4GSE6J5ERC66BAXHH4T7MQO65EP43ULBGMFFQCKXYX` (single admin, validation only) |
| Issuer | `GDRDXFUDSJJDZQEOV4Q4AQHQEQDAP4TJBIDONROGMIYZ7XBW63ZZ2IUT` |
| Oracle A | `GCXEPQ6PHUO42ZF5B5DWSDY6YYBKWTZDNP2VDTE77ARZPBWYDR7GDWL7` (project-operated) |
| Oracle B | `GCHI3B7DJSURAG6TL5CJZ3X3EW7AKWHPC4UUUO2F7JYJQZMTGFVBY56G` (project-operated; independence not claimed) |
| Borrower / old owner | `GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP` |
| Recovery new owner | `GDYDMC5TSALMH6WDBZOB4YCEH3AJIKAZ3A776UQBFSPDPUC5DZHCW2TR` |
| Recovery delay | 3600 s (contract minimum) |
| Reputation config | ABI v4, `min_oracles = 2`, `max_signal_age = 604800`, dispute window 3600, credential registry bound, provenance recorded for A and B |
| Credential config | ABI v2, issuer authorized |

| Contract | Contract ID | Uploaded WASM SHA-256 | Deploy tx |
|---|---|---|---|
| soulbound-token | `CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S` | `dd12a3d732ab1c9185637e917f735685d10ec0ec163cd134283e9d0e497d1aa2` | `4853c26c33905e230d1b4433fb6ba01296ba31fc357fb9ee65ee91138be36e3b` |
| credential-registry | `CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI` | `5694db27292c4b92db0bb9628999de5dd274cfe34ac23d15f9d719f6df2a1e38` | `8d2559bb792629ae59ae8f4e8c679eb7874913c33d188ad2e89fe0fc7d774993` |
| reputation-score | `CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL` | `95f689b6c6388388fecd67a4f9f926791f5aefa90597efb7d9121e786dcd1081` | `00399be7a40d81e8bdf78af18764bdd0b6679836886d7f646962506fb777448b` |
| identity-aggregator | `CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC` | `03e6b8cb3432c9e3699020f729699119359c7e1406655bdb92c3937719e9dbf0` | `99a419f22a74204ed124424295b9d22565097b9be178f4e9805ef6819f7c4331` |

The uploaded WASM hashes are the raw hashes reported by `stellar contract
upload`; they differ from the path-remapped hashes in
`contracts/wasm-manifest.json`, and both are recorded without editing one to
match the other.

Read-only recheck on 2026-12-14 confirmed 34/34 recorded setup/lifecycle/recovery
transactions and 16/16 lifecycle transactions still match RPC, plus 11/11 SDK
reads on Deployment 4; see
[`docs/evidence/deployment-readonly-recheck-2026-12-14.txt`](docs/evidence/deployment-readonly-recheck-2026-12-14.txt).

Recovery request 2 was completed after the contract-delayed `executableAt`:
transaction `2f6536daba42f862b4e9a20cb7cbf7231ef1af6234a24fb2008390f15e54cb2a`
(SUCCESS, ledger 6248983). Final state verified from RPC: old owner has no token,
new owner `GDYDMC5T…W2TR` holds the token with the preserved URI
`ipfs://oir-deployment4-identity` and `issuedAt = 1797264773`, and pending
recovery is cleared. Evidence:
[`docs/evidence/deployment4-recovery-evidence.json`](docs/evidence/deployment4-recovery-evidence.json).

### SDK dual-auth recovery rehearsal (2026-12-14, after completion)

The new SDK dual-authorization flow was exercised on Deployment 4 with token
holder `GDYDMC5T…W2TR` as old owner, `GBA2GALIT…DNP` as destination candidate,
and the Deployment 4 admin as transaction source. A local guard rejected
single-signer `beginRecovery` before submission. Both real flows succeeded and
each pending request was cancelled by the old owner, leaving the token holder
unchanged and no pending recovery:

| Flow | Transaction | Status |
|---|---|---|
| All-in-one `beginRecovery(admin, oldOwner, newOwner, newOwnerSigner)` | `e3c7fec8f8b2584005ac676ce82187b6c3fda258a800fb6bdedecf03443e1dad` | SUCCESS, ledger 6249134 |
| All-in-one cancel by old owner | `ee09c6486a3857171af06380d64800872f10da9b11369e2de39d2adc3a51f4fd` | SUCCESS, ledger 6249135 |
| Handoff `prepareBeginRecovery` → `signBeginRecoveryAuth` → `submitBeginRecovery` | `26e92658b67234fd0115001874d80f99ce07a8a721e0ec2cfa2d024db68c4657` | SUCCESS, ledger 6249136 |
| Handoff cancel by old owner | `16180188fef2a214e90318186a7c2ef2b62aa98ed68cafe0dfcf3cbe1726ed95` | SUCCESS, ledger 6249137 |

A first run stopped on evidence JSON serialization after its `begin_recovery`
transaction `674c187f549b6fdf1e5f013874a325ef6deba847b433d42f5d45886aa96f15b7`
succeeded (SUCCESS, ledger 6249131); preflight cleanup cancelled it with
`4f6e0f62c77b9adcfaf543068d4efdf22c5567e5a713fe4ac4d4b34d99539b5d` (SUCCESS,
ledger 6249133). Full record:
[`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json)
and [`docs/evidence/deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt).

### Deployment 4 initialization and configuration transactions

All verified SUCCESS with Soroban RPC; machine-readable record in
[`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json).

| Action | Transaction |
|---|---|
| Upload soulbound / credential / reputation / aggregator WASM | `1274a53d…`, `80682ccd…`, `c87fd022…`, `0cba296b…` |
| Deploy soulbound / credential / reputation / aggregator | see table above |
| Initialize soulbound | `768ef59551a260c56be54bc4ba0583bcd3a34f3d97397cd5349443f65efcc99c` |
| Initialize credential | `472e775acbd997b9bde32b913427dcbeecb9975d0244ebb4f2ac525470807eea` |
| Initialize reputation | `222cc789cc120e0c8be923e986587ffcb76482fb401c73430746bd87cfc3ec33` |
| Initialize aggregator | `020553427ff10bf39226bf4c6f2681efeec211c9d4c42b8991fc1b03c617fed1` |
| Add oracle A | `aa8cd759c3e1c6a6c1f85ab50721e0591980a802699b891a4d35d89216db8326` |
| Add oracle B | `5fe3015921ef532c02d999660c2b8e308d5df143ac084bccecdbacc6b6252c8f` |
| Set min oracles 2 | `16339b67e2c2191c1c0b2540e16afcf84c3d850e338dc634531fc11fbdae382d` |
| Set max signal age 604800 | `89b0f3920fc7bff0bab98dc5b18e093576ed09dfd17937a40f1293919098c64d` |
| Set dispute window 3600 | `39a0daa6c02171e0ba83a86ebbbb10ec86b7cc4b999c2f936faab04f36ebcb70` |
| Bind credential registry | `45a9b6525116377cd4d3d8deb253397d20c9ea535cc37f37d98f22545681d199` |
| Oracle provenance A | `74569171b81732d5beefaf7c41b21057ba6b611881724ebbdbfabd855e6acc9d` |
| Oracle provenance B | `c594a8b3f8b383d77ac4aa31b0733b02a6c6e83fa3625fd498ebd85a01fbb7ff` |
| Add issuer | `1d0525ac9338d1d7c54c681aaa8b5a316447e065f0e5ed962641ef6ecf33ce1d` |
| Set recovery delay 3600 | `df92c874d7c82e06b8ac44cbb20fbc1227126b90f418ff7f917731aa74aa1398` |
| Mint borrower soulbound | `816ee754108f31d83ac168aba76dd63a7138dd53e77ad1ccbf354538df64b142` |

Lifecycle, rejection, recovery, oracle, dispute and selective-disclosure
transaction hashes are listed in
[`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md) and the raw
state evidence. Negative paths that reached the ledger and failed on chain are
recorded here rather than hidden:

| Action | Expected | Status | Transaction | Ledger |
|---|---|---|---|---|
| Recovery begin with wrong multi-auth signer (attempt 1) | FAILED | FAILED | `a4df926e0aa57f15968ce4ecd634e0592df170bf55349b5d9f5808e2e1aaf661` | 6248247 |
| Recovery begin with wrong multi-auth signer (attempt 2) | FAILED | FAILED | `dea1c91bc8ca0aa45c2b74bcaa343a1e3e9947b9c67945c729e44b9fc1f2f19d` | 6248250 |
| Wrong-signer credential renewal | FAILED | FAILED | `6fffd6222204e47e735f3e2448f7f449fe3b30efff05f5836f5ab9943a138f13` | 6248281 |
| Borrower calls `add_oracle` | FAILED | FAILED | `a18b362b44b7a6e135d814134531e124a2674e91ad4522c3b28e8a48c5ca0913` | 6248285 |
| Unauthorized dispute resolve | FAILED | FAILED | `76f4718b5b257416dd94be3bcbca856ce3dd431293e73c6afd2a06a169baee3c` | 6248291 |
| CLI single-signer recovery begin attempts (rejected at submission) | FAILED | NOT_FOUND (never accepted) | `b00626a3…`, `b350bbb2…` | — |
| Early `complete_recovery` before contract delay | Rejected at simulation | not submitted | simulation failure (`InvalidAction`) | — |

Evidence index: [`docs/evidence/README.md`](docs/evidence/README.md) (Deployment
4 section). Screenshots:
[`docs/screenshots/deployment4-lending-eligible.png`](docs/screenshots/deployment4-lending-eligible.png),
[`docs/screenshots/deployment4-disclosure-verified.png`](docs/screenshots/deployment4-disclosure-verified.png).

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

At the time of this historical v2 run the score stayed at 662 because that
deployment had no credential-registry binding; the oracle had to submit
refreshed signals. In ABI v4 with the registry bound (Deployment 4; live Deployment 3 runs reputation v3 without the binding), `score()`/`signals()` apply the live registry credential cap on
every read, so credential changes take effect without resubmission (see the
Deployment 4 suspension/resume result: 727 -> 700 -> 727 with unchanged oracle
`updatedAt`).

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

## Timelock controller (2026-12-04 historical snapshot: not yet deployed; deployed later in Deployment 3)

[`contracts/timelock-controller`](contracts/timelock-controller) is implemented
and tested (14 tests, including a cross-contract test that proves the contract
address satisfies a target's `admin.require_auth()`). It had **not been
deployed as of 2026-12-04**; later Deployment 3 deployed the timelock
(`CDDQPJV5Q6J6VQLUCXHHEOOOUAB34DL55T3SOBVUXEKNKZZRJPCC4YLN`) and handed all four
protocol contract admins to it unless noted otherwise in the sections above.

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
predates source ABI v3. No redeploy was attempted in that pass.

---

# Deployment 2 — 2026-12-13 (ABI v3)

This is a **second, separate** Testnet deployment that was built from the
current source. It contains reputation ABI v3. **Deployment 1 above was not
modified**: its contracts, admin, data and transaction history are unchanged.

Why: the 2026-12-13 read-only pass showed that Deployment 1 fails
`version()`, `oracle_provenance()`, `dispute_window()` and `max_signal_age()`,
so the source and the live bytecode had to be reconciled to test the new ABI.

| Field | Value |
|---|---|
| Network | Stellar Testnet |
| Deployment date | 2026-12-13 |
| Stellar CLI | 30.0.1 |
| Rust | 1.100.1 (`rust-toolchain.toml`) |
| Soroban SDK | 21.7.6 |
| WASM target | `wasm32v1-none`, optimized release |
| Script | `scripts/deploy-testnet.sh` |
| Admin | `GBWBTIESY4AWQMQOCZDN2SRQ3NSW3NXUPRWEFXSBGRU4DUPSDGAMI3HQ` (single key, Friendbot-funded) |

The admin is one throwaway key: the multisig and timelock were **not** applied
here. The two oracles are both operated from this project, so this is not
independent decentralization.

## Deployed contracts (Deployment 2)

| Contract | Contract ID | Deployed module SHA-256 |
|---|---|---|
| soulbound-token | `CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5` | `0559b26ba5bef5db4f77e5849cba0943ac7f5c63066b581217d8f73d8bce5e1d` |
| credential-registry | `CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH` | `a42a4f93ade4349e3976b9a59fd3a09a1df547608992314e6009191c8eb0be49` |
| reputation-score (v3) | `CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU` | `3ad5fb4c4e93e7530efbfe6bf3aef9e67f417bb79fc89b42c3edab77ccea996d` |
| identity-aggregator | `CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME` | `8ef723918b8bcd613d8543e5ee6c16449e5620ed183514ea5a2d764099c5f971` |

The timelock controller was not deployed.

**Module hash versus the reproducible-build manifest:** the deploy script runs
`stellar contract build`, which does not apply the `--remap-path-prefix` flags
that `scripts/build-wasm.sh` uses. The module hashes above therefore differ from
`contracts/wasm-manifest.json`. `scripts/build-wasm.sh --check` passed on the
same commit before the deploy (all 5 artifacts matched the manifest), so the
source is reproducible; the deployed modules were built without the path remap.

## Deployment and initialization transactions

| Contract | Upload tx | Deploy tx | Init tx |
|---|---|---|---|
| soulbound-token | [`97a8eedd…67a1f`](https://stellar.expert/explorer/testnet/tx/97a8eedd98f683da27174b0f0d32faae318c048a461db115e85f87cca1167a1f) | [`14ae1448…7a74b`](https://stellar.expert/explorer/testnet/tx/14ae1448621aa9dd88075738ced299886605fe44146e50644a8d9ef23ccfa74b) | [`148d2c02…dd529`](https://stellar.expert/explorer/testnet/tx/148d2c02a3639856acfb8ef9a390e7ad6c7a5f8541c808adeacebbdb87cdd529) |
| credential-registry | [`ad76fcc0…1ab15`](https://stellar.expert/explorer/testnet/tx/ad76fcc085b9e8352f3817ca5775311394e690ba2fa07056946a45f93631ab15) | [`4602fabf…78b60`](https://stellar.expert/explorer/testnet/tx/4602fabf2e84e7037f632469472eac712fce7b2358ab7bde578e8a07d1978b60) | [`700b358d…a2ee5`](https://stellar.expert/explorer/testnet/tx/700b358dbe61b1233a411f34b68bdc24941bd723ebf005bc176ce244850a2ee5) |
| reputation-score | [`705648068…7db6d`](https://stellar.expert/explorer/testnet/tx/705648068b65abed7ef4efe7848e48371ac9e431cb9f1c6c5113b2c88ba7db6d) | [`2defa219…016ac`](https://stellar.expert/explorer/testnet/tx/2defa21931db071019dc0e56da05120102a2a383c085e5148bfd514c3ec016ac) | [`6f61b49b…e63853`](https://stellar.expert/explorer/testnet/tx/6f61b49b944eebb46a06bf35410ad44e89e6c6595952c99233ff515df0e63853) |
| identity-aggregator | [`85405c25…be8c1f`](https://stellar.expert/explorer/testnet/tx/85405c25d43dcfe88488e792f2f96d3327bbd37c259ed8ca5ffe0ffdf5be8c1f) | [`e5c6b519…797b`](https://stellar.expert/explorer/testnet/tx/e5c6b5196017e697259d3c63eb610aac3e71d0047f128afa691a73877556797b) | [`39d74246…5a5dd`](https://stellar.expert/explorer/testnet/tx/39d74246edd07af2dff092263309dcc59dad7c15d5e3868fb3f15fedf610a5dd) |

## Post-deployment configuration

| Action | Transaction |
|---|---|
| `add_oracle` A (`GBWBTI…I3HQ`) | [`f840acb8…11a36`](https://stellar.expert/explorer/testnet/tx/f840acb8265882efa3891c3ba0f57103130f56379dd07b48a441d63f5a611a36) |
| `add_oracle` B (`GDBHXG…2I4F`) | [`6b119717…a3abb`](https://stellar.expert/explorer/testnet/tx/6b119717a5da5dcb6e860f3de4acd67c268ffa7b23f1d456ec636e5773fa3abb) |
| `set_min_oracles(2)` | [`38d8c3e6…46823c`](https://stellar.expert/explorer/testnet/tx/38d8c3e626bc89ec23365dd23c0506d3e3729bf4cdbedeff430c23addf46823c) |
| `set_oracle_provenance` A | [`2d074d14…88be2`](https://stellar.expert/explorer/testnet/tx/2d074d1465e2b90ab3817824723ef8b8161e38ceb3c029115b93251a5d688be2) |
| `set_oracle_provenance` B | [`c6c5bc6c…ba97f`](https://stellar.expert/explorer/testnet/tx/c6c5bc6cce0c34a23bcb4d47bd4fee9983fe55c51a54e573a21ebbc5f0cba97f) |

Read back from chain (`docs/evidence/abi-surface-2026-12-13.txt`):

```
version          3
min_oracles      2
max_signal_age   604800
dispute_window   3600
oracles          ["GBWBTI…I3HQ", "GDBHXG…2I4F"]
provenance-B     {"name":"Reference oracle B","recorded_at":1797190422,"url":"https://github.com/softmind4all/Onchain-Identity-Reputation"}
```

## Write-path verification (Deployment 2)

Subject `GDNZ3X5NT3ZNT6FQHDMWXEO2DTHUVUFLDW7TCB25YR47R5HCXRIT52U3`.
The full captured output is in `docs/evidence/`.

| Step | Result | Transaction |
|---|---|---|
| Oracle A `submit_signals` | success | [`6e32975e…4300a`](https://stellar.expert/explorer/testnet/tx/6e32975e2bea54148a012491c520bdbfef02dccaab36aa08cd7d605eb394300a) |
| Oracle B `submit_signals` | success | [`38214b25…f80bf`](https://stellar.expert/explorer/testnet/tx/38214b25de4046b972a59b5d29be0877746800a361e33ebc8c30d630a84f80bf) |
| `score` / `signals` | `570`; tx 75, cred 85, gov 15, age 45, DeFi 25; 2 submissions | read only |
| `mint` soulbound token | success, `has` = true | [`ff2dd5a9…f605`](https://stellar.expert/explorer/testnet/tx/ff2dd5a91e6b94aaec87e17e06bbc232c2f3a4d28fa12092116c19017846f605) |
| `add_issuer` | success | [`d80ea15b…be235c`](https://stellar.expert/explorer/testnet/tx/d80ea15b4de9c988cec592cacbe2da3e74cb94979a459e17eeea180a0dbe235c) |
| `issue` KYC | success, `verify` = true | [`de202c9e…b9736`](https://stellar.expert/explorer/testnet/tx/de202c9e0bfde44b8402c8401b037f2507d00753be282bd83e31ef673c2b9736) |
| Aggregator `profile` | `{"credential_count":1,"has_soulbound":true,"reputation_score":570}` | read only |
| `challenge` (subject) | success, `is_disputed` = true, `score` = 0 | [`965ab758…9c62`](https://stellar.expert/explorer/testnet/tx/965ab758ad89f3979d9ad9991f1af216b37e25099daaac45ac758e964ef69c62) |
| `resolve_dispute(keep signals)` | success, `is_disputed` = false, `score` = 570 | [`479a45a9…f519c`](https://stellar.expert/explorer/testnet/tx/479a45a98df753a9e4a044f5750eef34210b980276aa80db1a72c386395f519c) |
| `submit_signals` from a non-oracle | rejected: `Error(WasmVm, InvalidAction)` | none (simulation failed) |

Credential content hash for the KYC issue:
`cf028844bd79d8df586b08c4853270ba1a0aabd4b6b3a0ecbbdf5f3f4e97aaca`
(SHA-256 of the ASCII string `reference-evidence-2026-12-13`).

Not tested on Deployment 2: stale-signal rejection (`max_signal_age`), because
it needs more than seven days of ledger time; and the error text behind the
rejected non-oracle call, because the CLI reports only `InvalidAction`.

## Which deployment is in service

Deployment 2 is the only one built from the current source, but **no hosted
service points at it yet**: `app/.env`, the backend environment, `render.yaml`
and the Vercel deployment still name the Deployment 1 IDs. Moving them is a
separate change that needs a redeploy of those services. Do not describe the
public demo as ABI v3 until that switch is made.
