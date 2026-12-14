# Identity Lifecycle Evidence

**Date:** 2026-12-14
**Network:** Stellar Testnet only. Nothing in this report was run on Mainnet.
**Audit status:** internal engineering verification only; **no independent audit**.
**Primary evidence:**

- [`docs/evidence/deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json)
  (raw machine-generated state transitions, transaction hashes and negative cases)
- [`docs/evidence/deployment4-recovery-evidence.json`](docs/evidence/deployment4-recovery-evidence.json)
- [`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json)
  and [`deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt)
- [`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json)
- [`docs/evidence/deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt)
- [`docs/evidence/deployment4-lending-cli.json`](docs/evidence/deployment4-lending-cli.json)
- [`docs/screenshots/deployment4-lending-eligible.png`](docs/screenshots/deployment4-lending-eligible.png)
- [`docs/screenshots/deployment4-disclosure-verified.png`](docs/screenshots/deployment4-disclosure-verified.png)

No secret key, seed phrase, or API key is recorded here. The synthetic credential
pack used for the drill (including its salts) was generated under `/tmp` and is
**not** committed.

## 1. Deployments involved

Two deployments exist and are deliberately not conflated:

| Deployment | Purpose | Admin posture | Contract IDs |
|---|---|---|---|
| **Deployment 3** (live hosted services) | Preserved existing governance deployment | 2-of-3 Stellar account, thresholds 2/2/2, timelock admin for all four protocol contracts | See [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) |
| **Deployment 4** (validation drill) | Fresh deployment from current source used for the end-to-end lifecycle and external integration evidence in this pass | Single admin key `GA6IVK…XYX`; **not** governance-equivalent to Deployment 3 | Soulbound `CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S` · Credential `CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI` · Reputation `CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL` · Aggregator `CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC` |

Deployment 3 was not replaced or modified. The lifecycle drill ran against
Deployment 4 because creating a fresh deployment does not require the unavailable
Deployment 3 signer secrets. Deployment 4's single-admin posture is a validation
limitation, not an improvement over Deployment 3.

Deployment 4 accounts used in the drill (public keys only):

- admin `GA6IVKFZXRQ4AH4GSE6J5ERC66BAXHH4T7MQO65EP43ULBGMFFQCKXYX`
- issuer `GDRDXFUDSJJDZQEOV4Q4AQHQEQDAP4TJBIDONROGMIYZ7XBW63ZZ2IUT`
- oracle A `GCXEPQ6PHUO42ZF5B5DWSDY6YYBKWTZDNP2VDTE77ARZPBWYDR7GDWL7`
- oracle B `GCHI3B7DJSURAG6TL5CJZ3X3EW7AKWHPC4UUUO2F7JYJQZMTGFVBY56G`
- borrower / old owner `GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP`
- new owner `GDYDMC5TSALMH6WDBZOB4YCEH3AJIKAZ3A776UQBFSPDPUC5DZHCW2TR`

Deployment 4 was configured with reputation ABI version 4, credential ABI
version 2, weights `[250, 300, 150, 150, 150]`, `min_oracles = 2`,
`max_signal_age = 604800`, dispute window `3600`, recovery delay `3600` (one
hour, the contract minimum), oracle provenance for both oracles, credential
registry bound to reputation, and issuer authorized. The deployment and
configuration transactions are listed in
[`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json)
and summarized in [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

## 2. Status by capability

Legend: **Implemented** = code exists; **Locally tested** = automated local
tests pass; **Testnet verified** = real Testnet transactions/reads recorded;
**Independently validated** = checked by a party outside this project;
**Not yet completed** = remaining gap.

| Capability | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Freighter connect / restore / disconnect | Yes (`app/`, `examples/lending-credit/web/`, SDK browser entry) | Yes (unit tests + lending web mocked-bridge Playwright + real Freighter/Varial 5.54.0 extension run) | Yes — mocked bridge plus real extension connect, SEP-53 sign-in and on-chain reads/selective disclosure on Deployment 4 | No | Real Freighter extension not automated for main-app recovery handoff or dispute UI; current D4 extension run shows negative eligibility because the token was recovered |
| Identity registration (soulbound mint) | Yes (contract, SDK, app UI, admin script) | Yes (contract + SDK + app tests) | Yes (`soulbound:mint:borrower` tx `816ee754…`) | No | Hosted Deployment 3 admin write path remains disabled without secrets |
| Credential issuance / verification | Yes (contract, SDK, app UI, backend API, CLI) | Yes | Yes (KYC, RESIDENCY, REVOKE, TEMP issued and verified on Deployment 4) | No | — |
| Credential revocation | Yes | Yes | Yes (`REVOKE` removed; `has=false`, `verify=false`, count decremented) | No | Unauthorized borrower revoke rejected (simulation) |
| Credential renewal | Yes | Yes | Yes (KYC expiry extended to `1860337054`; wrong-signer renewal failed on chain) | No | — |
| Credential expiry | Yes (contract `verify`, `credentialStatus`, UI status) | Yes | Yes (TEMP credential valid, then expired after 27 s while still stored) | No | — |
| Issuer suspension / resume | Yes | Yes | Yes (suspended: status `issuer_suspended`, count 0, score 700; resumed: valid, score 727; renew/issue rejected while suspended) | No | — |
| Identity recovery (begin / cancel / complete) | Contract yes; SDK `beginRecovery(..., newOwnerSigner)` auth-entry signing and `prepareBeginRecovery` / `signBeginRecoveryAuth` / `submitBeginRecovery` handoff APIs; app Freighter `signAuthEntry` and three-step admin/new-owner/admin controls | Yes (contract dual-auth tests; SDK `auth-entry`/signer tests; app Freighter adapter tests) | Yes — lifecycle dual-auth begin (`516379…`), cancel (`783508…`), begin #2 (`3af27a…`), early complete rejected, delayed complete `2f6536…` SUCCESS at ledger 6248983; SDK all-in-one and handoff begin/cancel rehearsal all SUCCESS (`e3c7fe…`, `ee09c6…`, `26e926…`, `161801…`), state restored | No | Real Freighter extension automated E2E for the handoff UI not run; Deployment 3 admin is the timelock contract, so direct-admin handoff applies to direct-admin deployments such as D4 and D3 admin calls require timelock scheduling |
| Credential changes → reputation updates | Yes (registry-bound credential signal cap evaluated on every score read) | Yes | Yes (suspension dropped credential signal and score from 727 to 700 immediately; resume restored 727; oracle `updatedAt` unchanged) | No | If a deployment does not bind the credential registry, only the oracle-submitted credential signal applies and oracles must resubmit; other signals always require oracle resubmission. |
| Oracle quorum, nonce, evidence, provenance, history | Yes | Yes | Yes (two oracles, median 727, replay/duplicate/unauthorized rejected, nonce increments, history recorded) | No | Oracle independence: both oracle keys are project-controlled and are **not** independent operators (see [`ORACLE_INDEPENDENCE_REPORT.md`](ORACLE_INDEPENDENCE_REPORT.md)) |
| Dispute and correction | Yes | Yes | Yes (challenge froze score to 0, admin resolve with correction recorded prior/new 727; borrower resolution failed on chain) | No | — |
| Transaction history / status tracking | Yes (SDK `getTransactionStatus`, `getAddressHistory`, app local tx log + status checks) | Yes | Yes (16 lifecycle txs checked SUCCESS; 17 address history events; 4 credential types discovered) | No | Event scan is bounded by RPC rolling window (~10,000 ledgers observed on public SDF Testnet) |
| Selective disclosure presentation | Yes (SDK `oir.sd.v1`, verified in browser and CLI) | Yes | Yes (valid presentation accepted; replay, tampered claim, missing claim, expired challenge rejected; only `kycLevel` and `country` revealed) | No | Custom hash-based scheme, not zero-knowledge and not independently audited (see [`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md)) |
| SDK / backend / frontend / contract integration | Yes | Yes | Yes (lending web + CLI read Deployment 4; backend `/v1` tests use SDK/contract schema) | No | Hosted backend still points at Deployment 3 |

## 3. Lifecycle transaction evidence (Deployment 4)

All hashes below were confirmed with Soroban RPC `getTransaction` via
`sdk/src/transaction.ts`; the machine-readable transcript is
[`deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json)
and deployment setup hashes are in
[`deployment4-verification.json`](docs/evidence/deployment4-verification.json).

| Step | Label | Transaction hash | Status |
|---|---|---|---|
| Issue KYC credential | `credential:issue:KYC` | `2bf7578345d6940996a6ea0133d270339e41913590e96159008ad61750730206` | SUCCESS (ledger 6248277) |
| Issue RESIDENCY credential | `credential:issue:RESIDENCY` | `089c2c1fab1637e8148cc597ac7cb540f91563cf8d4c31218330132d198c60db` | SUCCESS (6248278) |
| Issue REVOKE credential | `credential:issue:REVOKE` | `688b8736e1a6dcd2891fdef0eeb7611a9bd7b00ec25801e79efe337fb3809ee0` | SUCCESS (6248279) |
| Revoke REVOKE credential | `credential:revoke:REVOKE` | `29161ab910792497a5588e4a908ca1a485215d82cde2584b955b2eb8f1d4cecd` | SUCCESS (6248280) |
| Renew KYC credential | `credential:renew:KYC` | `81e6c684f50f093a82dbbc617494594921e8fc4fee83725b38bbfc9ea9c7537e` | SUCCESS (6248282) |
| Oracle A submit nonce 1 | `oracle:A:submit:nonce1` | `76921dd51a626915749c66cc4671e2c6c66bc0c0fdce6a5f997d115da907f11d` | SUCCESS (6248283) |
| Oracle B submit nonce 1 | `oracle:B:submit:nonce1` | `ea771c8d5150b11324f6a7400f8fc16d6b5126c7f9b14cecefb497b49bd33afd` | SUCCESS (6248284) |
| Oracle A submit nonce 2 | `oracle:A:submit:nonce2` | `36175c09456527f3747959c5a898a1879651a5b3beb2cbf2ff72b2b5673e2ce3` | SUCCESS (6248286) |
| Remove oracle B | `oracle:admin-remove:B` | `4eec9e8b94632177d4bc5bde6fce995d5b49def194484bcc61cb760b31a59b17` | SUCCESS (6248287) |
| Re-add oracle B | `oracle:admin-readd:B` | `ee6a4dbd23ef80cc49a3b9b96f803bdc5025d2d5c6e809b5bb8534fe7d6f8a1a` | SUCCESS (6248288) |
| Oracle B submit nonce 2 | `oracle:B:submit:nonce2` | `12bd4ae5c23930ae94d940df82e45838e75736b69457fc37eb9dd0a850d78686` | SUCCESS (6248289) |
| Open dispute | `dispute:challenge` | `245752a2c84c9fc5589b95299d5679995b91941cf711cb22867dbe13f965f6bf` | SUCCESS (6248290) |
| Resolve with correction | `dispute:resolve-with-correction` | `ae325d7a2d9f818fb3d0f187379ea0a9bb99d726501ae2fbce908cfdba13ec90` | SUCCESS (6248292) |
| Suspend issuer | `credential:suspend-issuer` | `caea5c7de297fdc89e909ab8ad8ec726b0c07283e08cdbe32c64979c233e6bb7` | SUCCESS (6248293) |
| Resume issuer | `credential:resume-issuer` | `abab8e8548146141d842120bde21ffb41434e00596209804c3a5e7e3bad5904c` | SUCCESS (6248294) |
| Issue short-lived TEMP | `credential:issue:TEMP` | `ff2c8ee0d08e75dc5d648517a2324038e5aa6bc344609b1b1be48b3a0db7c666` | SUCCESS (6248295) |
| Begin recovery request 1 | `recovery:begin:request-1` | `516379944aa72dfc3492dae431d6324409f0aea5c158299b67668b2f96618366` | SUCCESS (6248252) |
| Cancel recovery request 1 | `recovery:cancel` | `7835089ca1b7325bf97d69cba3912e7daa2496d04ca4df5e4d05bf83ea79bc73` | SUCCESS (6248256) |
| Begin recovery request 2 | `recovery:begin:request-2` | `3af27a16b9c93ad00d8b0b56779314f2b63a705a9f473a1caa1e46b63d99d34d` | SUCCESS (6248258) |
| Complete recovery request 2 | `recovery:complete` | `2f6536daba42f862b4e9a20cb7cbf7231ef1af6234a24fb2008390f15e54cb2a` | SUCCESS (6248983) |

Recovery timing: request 2 was created at `requestedAt = 1797264943`
(2026-12-14T16:15:43Z) with `executableAt = 1797268543`
(2026-12-14T17:15:43Z). An early `complete_recovery` attempt before the delay
was rejected by the contract (`HostError: Error(WasmVm, InvalidAction)`); see
[`docs/evidence/deployment4-recovery-early-attempt.json`](docs/evidence/deployment4-recovery-early-attempt.json).
After the delay, completion transaction `2f6536daba42f862b4e9a20cb7cbf7231ef1af6234a24fb2008390f15e54cb2a`
succeeded (ledger 6248983). Read-only RPC checks confirmed
`oldOwnerHasToken = false`, `newOwnerHasToken = true`, old token `null`, new
token `{uri: "ipfs://oir-deployment4-identity", issuedAt: "1797264773"}`, and
`pendingRecovery = null`; see
[`docs/evidence/deployment4-recovery-evidence.json`](docs/evidence/deployment4-recovery-evidence.json).

### SDK dual-auth recovery rehearsal (after completion)

The new SDK/recovery flow was exercised on Deployment 4 with the token holder
`GDYDMC5T…W2TR` as `oldOwner`, `GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP`
as the proposed `newOwner`, and the admin as transaction source:

| Path | Action | Transaction | Status |
|---|---|---|---|
| All-in-one | `beginRecovery(admin, oldOwner, newOwner, newOwnerSigner)` authorizes admin envelope + new-owner auth entry | `e3c7fec8f8b2584005ac676ce82187b6c3fda258a800fb6bdedecf03443e1dad` | SUCCESS, ledger 6249134 |
| All-in-one | `cancelRecovery` by old owner | `ee09c6486a3857171af06380d64800872f10da9b11369e2de39d2adc3a51f4fd` | SUCCESS, ledger 6249135 |
| Handoff | `prepareBeginRecovery` (admin) → `signBeginRecoveryAuth` (new owner) → `submitBeginRecovery` (admin) | `26e92658b67234fd0115001874d80f99ce07a8a721e0ec2cfa2d024db68c4657` | SUCCESS, ledger 6249136 |
| Handoff | `cancelRecovery` by old owner | `16180188fef2a214e90318186a7c2ef2b62aa98ed68cafe0dfcf3cbe1726ed95` | SUCCESS, ledger 6249137 |

A local guard rejected `beginRecovery` without `newOwnerSigner` before
submission. Both pending requests were cancelled as old owner, and final reads
confirmed the token holder is unchanged (`oldOwnerHasToken = true`,
`newOwnerHasToken = false`, `pendingRecovery = null`). The first script run also
left a confirmed `begin_recovery` transaction
`674c187f549b6fdf1e5f013874a325ef6deba847b433d42f5d45886aa96f15b7` (SUCCESS,
ledger 6249131) after stopping on evidence serialization; preflight cleanup
cancelled it with `4f6e0f62c77b9adcfaf543068d4efdf22c5567e5a713fe4ac4d4b34d99539b5d`
(SUCCESS, ledger 6249133). Full record:
[`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json)
and [`docs/evidence/deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt).

## 4. State transitions observed

From [`deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json):

- **Issuance:** `credentialTypes = ["KYC","RESIDENCY"]`, active count 2.
  KYC content hash `6b20368a…` (salted `oir.v1` commitment for a synthetic
  holder); RESIDENCY `76da3d95…`.
- **Revocation:** before `{verify:true, count:3, types:["KYC","RESIDENCY","REVOKE"]}`;
  after `{has:false, verify:false, status:"absent", count:2, types:["KYC","RESIDENCY"]}`.
- **Renewal:** KYC expiry changed from `1799857034` to `1860337054`; issued
  time and content hash unchanged.
- **Oracle quorum:** oracle A and B each submitted normalized signals
  `[txVolume=100, credentialCount=100, governanceVotes=100, accountAgeDays=100, defiInteractions=100]`.
  Contract-capped credential signal = 9 because the registry reports 2 active
  credentials: `floor(100 * 2 / (2 + 20)) = 9`. Score = 727
  (`weightedSum = 72700`; `floor(72700/100) = 727`). Provenance records:
  "Project-operated oracle A/B (Deployment 4)". Submissions carry nonce,
  evidence hash and `urn:sha256:` URI; A evidence hash `28e5da33…`, B `47396a0f…`.
- **Oracle history and protection:** score history records both nonces and
  aggregate scores; replay of nonce 1, duplicate evidence, unauthorized
  submission, and removed-oracle submission were all rejected.
- **Oracle removal:** removing B set `isOracleB=false`, score 0, submission
  count 1, oracle count 1; re-adding B and submitting nonce 2 restored score 727.
- **Dispute:** challenge set `isDisputed=true`, dispute opened by borrower;
  contract `score` returned 0 while disputed; unauthorized resolve by borrower
  failed on chain at ledger 6248291; admin resolve with correction succeeded,
  clearing dispute and recording reason `"Testnet drill: submissions reviewed, no signal changes"`,
  evidence hash `08d9ac5f…`, priorScore 727, newScore 727.
- **Issuer suspension:** `isSuspended=true`; KYC status became
  `issuer_suspended` with `issuerSuspended=true`; credential count 0; contract
  score 700 on read immediately (credential signal 0 from the live registry
  cap; other signals 100; oracle `updatedAt` unchanged); selective-disclosure
  verification failed with `credential is not valid (issuer_suspended)`; renew
  and issue were rejected.
- **Issuer resume:** `isSuspended=false`; KYC status `valid`, count 2, score 727
  on read immediately, disclosure valid again.
- **Expiry:** TEMP issued with `expiresAt = 1797265155`; initially
  `verify=true`, count 3, types include `TEMP`; after expiry `verify=false`,
  `has=true`, status `expired`, active count 2, `credentialTypes` still includes
  `TEMP` (expired records remain stored; only active count and `verify` change).
- **Final profile before recovery completion:** borrower has soulbound token, active credential count 2,
  reputation score 727, signals fresh (66 s old at check), oracle count 2 of
  minimum 2, no open dispute; lending policy decision `eligible: true`.
- **Credential discovery and history:** `discoverCredentialTypes` returned four
  types ordered by most recent event: TEMP (issued, ledger 6248295), REVOKE
  (revoked, 6248280), RESIDENCY (issued, 6248278), KYC (issued, 6248277).
  `getAddressHistory` returned 17 events across credential-registry and
  reputation-score contracts, newest first.

## 5. Negative / unauthorized cases

| Case | Result | Evidence |
|---|---|---|
| Wrong-signer KYC renewal | Included and FAILED on chain at ledger 6248281, tx `6fffd622…` | lifecycle evidence + verification JSON |
| Credential type > 64 bytes | Rejected at simulation: `HostError: Error(WasmVm, InvalidAction)` | lifecycle evidence |
| Borrower attempts credential revoke | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Oracle A replays nonce 1 | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Oracle A reuses prior evidence hash | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Unauthorized oracle submission | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Borrower attempts `add_oracle` | Included and FAILED on chain at ledger 6248285, tx `a18b362b…` | lifecycle evidence + verification JSON |
| Removed oracle B submits | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Oracle submits during open dispute | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| Unauthorized dispute resolve | Included and FAILED on chain at ledger 6248291, tx `76f4718b…` | lifecycle evidence + verification JSON |
| Renew / issue while issuer suspended | Rejected at simulation: `InvalidAction` | lifecycle evidence |
| CLI single-signer `begin_recovery` attempts | Never accepted on chain (`NOT_FOUND`): tx `b00626a3…`, `b350bbb2…` | verification JSON |
| Multi-auth `begin_recovery` with wrong signer | Included and FAILED at ledgers 6248247 and 6248250: tx `a4df926e…`, `dea1c91b…` | verification JSON |
| Early `complete_recovery` before delay | Rejected at simulation: `HostError: Error(WasmVm, InvalidAction)` | [`docs/evidence/deployment4-recovery-early-attempt.json`](docs/evidence/deployment4-recovery-early-attempt.json) |
| Selective-disclosure replay / tampered claim / missing required claim / expired challenge | All rejected with specific errors | lifecycle evidence |

## 6. Frontend, backend and SDK integration

- **SDK:** `SoulboundTokenClient`, `CredentialRegistryClient`,
  `ReputationScoreClient`, `IdentityAggregatorClient`,
  `getTransactionStatus`, `discoverCredentialTypes`, `getAddressHistory`, and
  `disclosure` exports (`oir.sd.v1`, SEP-53 verification, challenge store,
  `PresentationVerifier`). Dual-auth recovery adds `Signer.signAuthEntry`,
  generic auth-entry signing, and the `prepareBeginRecovery` /
  `signBeginRecoveryAuth` / `submitBeginRecovery` handoff. Unit tests: 8 suites,
  63 passed, 1 skipped (opt-in Testnet suite). See
  [`docs/evidence/ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt).
- **Backend:** read-only `/v1` protocol API and tested evidence/canonical JSON
  helpers; 14 suites, 133 tests pass. Hosted Render service still serves
  Deployment 3 and remains read-only (write secrets unset).
- **Main app (`app/`):** Next.js 16.5 production build, 9 suites / 53 unit
  tests pass, lint passes, 4 Playwright browser tests pass (no-wallet dashboard,
  verify-page input validation, malformed profile reject, navigation). UI
  includes connect/disconnect, mint, issue/verify/revoke, renewal,
  suspend/resume, three-step recovery begin (prepare admin XDR, sign as new
  owner via `FreighterSigner.signAuthEntry`, submit with admin),
  cancel/complete controls, dispute challenge/resolve/resolve-with-correction
  controls and local transaction history/status checks.
- **External lending integration (`examples/lending-credit/`):** CLI and web UI
  (`examples/lending-credit/web/`) consume only the SDK. Web Playwright test
  uses a mocked Freighter postMessage bridge to exercise connect → SEP-53
  sign-in → on-chain reads → eligibility → selective-disclosure presentation
  verification against Deployment 4. In addition, the official Freighter/Varial
  5.54.0 extension was run in Playwright against the same gateway: connect,
  SEP-53 sign-in, on-chain policy read (rejected on identity because the D4
  borrower token was recovered; credential/score/quorum checks passed) and
  selective disclosure accepted. See [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md)
  and `docs/evidence/deployment4-real-freighter-extension-flow.txt`.

## 7. Honest limitations and not-yet-completed items

1. **Recovery multi-auth:** the contract requires both admin and new owner
   authorization on `begin_recovery`. This is now supported in the SDK
   (`beginRecovery(..., newOwnerSigner)`, or the three-step
   `prepareBeginRecovery` / `signBeginRecoveryAuth` / `submitBeginRecovery`
   handoff) and in the app (`FreighterSigner.signAuthEntry` plus three-step UI
   controls), and was exercised with real Deployment 4 transactions. The
   real Freighter extension was not automated for the UI handoff in this pass.
   Deployment 3's admin is the timelock contract, so admin authorization there
   must be scheduled through the timelock rather than a direct admin wallet
   signature.
2. **Independent validation:** nothing in this objective has been validated by
   an independent third party.
3. **Deployment 4 is single-admin:** it is a validation deployment, not the
   governance-tracked Deployment 3. Hosted services were not switched to
   Deployment 4.
4. **Event history window:** public SDF Testnet `getEvents` returned no results
   beyond roughly 10,000 ledgers in observation; `discoverCredentialTypes` and
   `getAddressHistory` default to that lookback and are recent-activity feeds,
   not lifetime ledgers. Current credential types are available from the
   on-chain `credential_types` getter (credential ABI v2) when deployed.
5. **Frontend recovery flow:** app UI now implements begin as a three-step
   admin-prepare / new-owner-auth-entry-sign / admin-submit flow and can
   cancel/complete; the Freighter adapter is unit tested and the SDK handoff
   methods were verified on Testnet, but no real browser extension session was
   automated for this UI in this pass. The committed lending Playwright E2E
   uses a mocked Freighter bridge; a separate real-extension playtest of the
   lending gateway (connect, SEP-53, policy read, selective disclosure) was
   recorded on 2026-12-14.
6. **Reputation update trigger:** when the credential registry is bound (as on
   Deployment 4), `score()`/`signals()` call
   `credential_count` live, so credential revocation/expiry/suspension changes
   the credential signal immediately without an oracle resubmission. The drill
   observed score 700 under suspension and 727 after resume with oracle
   `updatedAt` unchanged. Other activity signals still update only when oracles
   submit fresh signals, and an unbound deployment has no live credential cap.
