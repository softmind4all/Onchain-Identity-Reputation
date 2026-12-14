# Acceptance Readiness Report

**Date:** 2026-12-14
**Repository:** `Onchain-Identity-Reputation` (working tree based on commit `d4cd423`, plus the 2026-12-14 real-extension evidence and documentation updates)
**Network:** Stellar Testnet only. No Mainnet deployment exists.
**Audit status:** **NOT independently audited.** All validation in this report is
internal engineering work. No external auditor or independent validator has
reviewed the contracts, backend, SDK, cryptography or frontends.

This report is the top-level status summary for the acceptance pass. Every
claim below distinguishes **Implemented**, **Locally tested**, **Testnet
verified**, **Independently validated**, and **Not yet completed**, and links to
the underlying evidence. Testnet transactions and test outputs are recorded in
the files referenced here; nothing is fabricated.

## 1. Required documentation index

| Document | Purpose |
|---|---|
| [`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md) | Objective 1: identity/credential/reputation lifecycle, transactions, state transitions, negative cases, limitations |
| [`ORACLE_INDEPENDENCE_REPORT.md`](ORACLE_INDEPENDENCE_REPORT.md) | Objective 2: oracle authorization, quorum, replay/evidence protection, provenance, explicit non-independence statement |
| [`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md) | Objective 3: `oir.sd.v1` scheme, testnet/browser evidence, cryptographic assumptions and limitations |
| [`SECURITY_REVIEW_PACKAGE.md`](SECURITY_REVIEW_PACKAGE.md) | Objective 4: architecture, trust boundaries, access control, backend/secrets/wallet posture, internal findings, test instructions |
| [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md) | Objective 5: SDK-only external lending CLI and browser gateway, policy rules, live Testnet evidence and mock caveats |
| [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) | Deployment 3 (live hosted governance deployment) and Deployment 4 (single-admin validation deployment), IDs, WASM hashes and transactions |
| [`ACCEPTANCE_READINESS_REPORT.md`](ACCEPTANCE_READINESS_REPORT.md) | This report: cross-objective readiness matrix, verification summary, remaining blockers |

Supporting documents updated in this pass: [`docs/DEVELOPER_INTEGRATION_GUIDE.md`](docs/DEVELOPER_INTEGRATION_GUIDE.md),
[`docs/privacy-threat-model.md`](docs/privacy-threat-model.md),
[`docs/architecture.md`](docs/architecture.md),
[`docs/security-audit-package.md`](docs/security-audit-package.md),
[`docs/evidence/README.md`](docs/evidence/README.md), [`README.md`](README.md),
[`sdk/README.md`](sdk/README.md),
[`examples/lending-credit/README.md`](examples/lending-credit/README.md),
[`TESTING.md`](TESTING.md), [`CHANGELOG.md`](CHANGELOG.md).

## 2. Readiness by objective

### Objective 1 — Complete identity lifecycle

| Capability | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Freighter connect/disconnect and network guard | Yes (`app/`, `examples/lending-credit/web/`, SDK browser entry) | Yes (unit tests; main app Playwright 4/4; lending web mocked-bridge Playwright 2/2; real Freighter/Varial 5.54.0 extension run against the lending gateway on D4) | Yes — mocked bridge plus real extension connect, SEP-53 sign-in and on-chain read/disclosure flow on Deployment 4 (`deployment4-real-freighter-extension-flow.txt`); earlier main-app real-extension run in `freighter-run.txt` | No | Real extension run on D4 currently shows policy rejection because the borrower token was recovered to the new owner; real-extension recovery handoff and dispute UI automation still not run |
| Identity registration (soulbound mint) | Yes (contract, SDK, app UI, scripts) | Yes (contract/SDK/app tests) | Yes — Deploy 4 mint `816ee754…`; lifecycle drill | No | Hosted Deployment 3 admin writes remain disabled without secrets |
| Credential issuance / verification | Yes (contract ABI v2, SDK, app UI, backend API, CLI) | Yes | Yes — KYC, RESIDENCY, REVOKE, TEMP issued and read back on Deploy 4 (`2bf757…`, `089c2c…`, `688b87…`, `ff2c8e…`) | No | — |
| Credential revocation | Yes | Yes | Yes — `REVOKE` removed, count decremented; unauthorized borrower revoke rejected (`29161a…`) | No | — |
| Credential renewal | Yes | Yes | Yes — KYC expiry extended to `1860337054`; wrong-signer renewal failed on chain (`81e6c6…`, `6fffd62…`) | No | — |
| Credential expiration | Yes (`verify`, `credentialStatus`, UI status) | Yes | Yes — short-lived TEMP valid then expired while still stored | No | — |
| Issuer suspension / resume | Yes | Yes | Yes — suspended status, active count 0, score capped to 700 immediately; resumed count 2, score 727 immediately; renew/issue rejected while suspended | No | — |
| Identity recovery (begin / cancel / complete) | Contract yes; SDK dual-auth signing (`beginRecovery(..., newOwnerSigner)`, `prepareBeginRecovery` / `signBeginRecoveryAuth` / `submitBeginRecovery`); app Freighter `signAuthEntry` and three-step admin/new-owner/admin controls | Yes (contract dual-auth tests, SDK auth-entry/signer tests, app Freighter adapter tests) | Yes — lifecycle dual-auth begin (`516379…`), cancel (`783508…`), begin #2 (`3af27a…`), early complete rejected, delayed complete `2f6536…` SUCCESS at ledger 6248983; SDK all-in-one begin/cancel and handoff begin/cancel rehearsal SUCCESS (`e3c7fe…`, `ee09c6…`, `26e926…`, `161801…`, state restored) | No | Real Freighter extension automated E2E for the handoff UI not run; Deployment 3 admin is the timelock contract, so admin calls there must be scheduled through the timelock |
| Reputation updates following credential changes | Yes (live registry-bound credential cap in aggregate reads) | Yes (contract tests + integration) | Yes — suspension dropped score from 727 to 700 immediately and resume restored 727 with oracle `updatedAt` unchanged | No | Unbound deployments still rely on oracle resubmission for credential changes; other activity signals always require fresh oracle submissions |
| Transaction history / status tracking | Yes (`getTransactionStatus`, `getAddressHistory`, app tx log) | Yes | Yes — lifecycle txs checked SUCCESS; 17 history events; 4 credential types discovered | No | Event scan limited to observed RPC window (~10,000 ledgers) |
| Frontend / backend / SDK / Soroban integration | Yes | Yes | Yes — Deploy 4 reads from lending web/CLI; backend schema tests | No | Hosted backend/frontend still serve Deployment 3 |
| End-to-end Testnet lifecycle evidence | Yes | Yes | Yes — full transcript in `deployment4-lifecycle-evidence.json`, `deployment4-verification.json`, `deployment4-recovery-evidence.json`, `deployment4-sdk-dual-auth-recovery.json`, screenshots | No | — |

### Objective 2 — Independent reputation oracle validation

| Capability | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Multiple authorized oracle keys | Yes (`add_oracle`, `remove_oracle`, `is_oracle`, `oracles`) | Yes | Yes — Oracle A and B added, B removed and re-added on Deploy 4 | No | **Operators are not independent:** both keys are project-workspace controlled |
| Authorization / revocation | Yes (admin-only oracle-set changes; `require_auth`) | Yes | Yes — borrower `add_oracle` failed on chain (`a18b362b…`); removed oracle submission rejected | No | — |
| Replay protection | Yes (monotonic per-oracle nonce) | Yes | Yes — replay of A nonce 1 rejected (`InvalidAction`) | No | — |
| Duplicate submission prevention | Yes (evidence hash uniqueness) | Yes | Yes — reusing A evidence hash rejected | No | — |
| Evidence provenance | Yes (evidence hash + `urn:sha256:` URI, provenance metadata) | Yes | Yes — provenance recorded for A/B and both say project-operated | No | Provenance does not prove off-chain data truth |
| Transparent scoring methodology | Yes (weights `[250,300,150,150,150]`, median, quorum, freshness, credential binding) | Yes (property tests + math) | Yes — raw formula computed 727, contract returned 727 | No | — |
| Reputation update history | Yes (`score_history`) | Yes | Yes — recorded across nonce 1/2 | No | — |
| Expiration / revocation handling | Yes (`max_signal_age`; oracle removal purges submissions) | Yes | Yes — removing B reduced score to 0/count 1; freshness configured 604800 s | No | No on-chain scheduler; backend keeper must keep submitting |
| Dispute and correction | Yes (`challenge`, resolve with correction record); app `DisputePanel` + dashboard handlers for challenge/resolve/resolve-with-correction | Yes (contract/SDK tests; app `dispute.ts` and `DisputePanel` tests) | Yes — borrower resolve failed on chain (`76f4718b…`); admin resolution succeeded (`ae325d7a…`) | No | Resolution is admin-trusted; dispute UI not driven through the real Freighter extension; on Deployment 3 admin resolution must be scheduled through the timelock |
| Protection against unauthorized manipulation | Yes (auth, allow-list, nonce, evidence uniqueness, dispute freeze, credential binding) | Yes | Yes — unauthorized/removed/replay/duplicate/disputed submissions rejected | No | Majority collusion of authorized oracles out of scope; off-chain methodology trusted |
| Multiple independent oracle operators | Mechanism supports N oracles | N/A (cannot test human independence locally) | Two keys tested, **same operator** | No | **Not achieved.** Recruit ≥3 independent operators with separate custody/data pipelines; see `ORACLE_INDEPENDENCE_REPORT.md` |
| Scoring model, trust assumptions, limitations documented | Yes | N/A | N/A | No | — |

### Objective 3 — Privacy and selective disclosure

| Capability | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Existing privacy architecture inspection | Yes — salted `oir.v1` commitments and threat model were present and preserved | N/A | Yes | No | — |
| Selective credential disclosure | Yes — `oir.sd.v1` Merkle claim commitments, canonical JSON, per-claim salts | Yes (SDK disclosure suite) | Yes — CLI + browser; only `kycLevel` and `country` revealed | No | **Not zero-knowledge**; custom hash-based scheme; qualitative comparison of SD-JWT/BBS+/AnonCreds/ZK added, but no standard adopted or interoperability-tested |
| Commitment verification against on-chain credential hash | Yes — resolver checks `contentHash` | Yes | Yes — `commitmentMatchesOnChain: true` | No | — |
| Privacy-preserving presentation | Yes — `oir.pres.v1` presentation with disclosed claims and Merkle paths | Yes | Yes | No | Not ZK; reveals disclosed values and credential metadata; holder is trusted in honest flow |
| Verification challenge / nonce | Yes — `oir.chal.v1` with random nonce, verifier, purpose, TTL 300 s | Yes | Yes | No | `InMemoryChallengeStore` is single-process/non-durable; production needs shared atomic store |
| Proof expiration | Yes — challenge expiry | Yes | Yes — expired challenge rejected | No | Clock skew boundaries; no on-chain proof expiry |
| Replay protection | Yes — single-use challenge consumption + holder signature | Yes | Yes — replay rejected (`challenge unknown, expired or already used`) | No | Single-process store limitation |
| Sensitive info minimization | Yes — only requested claims disclosed; mocked-bridge browser test asserts hidden claims absent | Yes | Yes — `birthYear` and `fullName` absent from output/screenshot; pack stays off chain | No | Predicate proofs without revealing value not provided (`kycLevel >= 3` reveals `3`) |
| Secure metadata handling | Yes — PII/salts off chain; synthetic pack in `/tmp`, textarea cleared before screenshot | Yes | Yes | No | On-chain events still reveal issuer/subject/type/timing |
| Cryptographic assumptions / limitations documented | Yes — `SELECTIVE_DISCLOSURE_EVIDENCE.md` section 4; qualitative standard comparison in section 2.1 | N/A | N/A | No | External cryptographic review and standard interoperability prototype not performed |

### Objective 4 — External security validation

| Activity | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Contract access control / admin / oracle / credential / recovery / arithmetic review | Yes — internal review, `SECURITY_REVIEW_PACKAGE.md` | Contracts: 123 tests passed, 3 ignored, fmt/clippy clean | Deploy 4 negative/unauthorized transactions verified | No | Independent audit not performed |
| Backend authn/authz, rate limiting, idempotency, secrets review | Yes — internal review; constant-time keys, rotation, memory/Redis stores, audit logs, metrics | Backend: 14 suites, 133 tests | Hosted backend read-only; no write secrets in repo | No | No live load/penetration test; no independent review |
| Wallet signing and frontend transaction handling review | Yes — incl. Freighter `signAuthEntry`, SDK auth-entry flow and dispute controls | App: lint, 9 suites/53 unit, production build, 4 Playwright; lending web: lint/typecheck/6 unit/build/2 mocked-Freighter Playwright; official Freighter/Varial 5.54.0 extension run in Playwright for connect/SEP-53/disclosure | SEP-53 sign-in/verification and SDK dual-auth recovery (all-in-one and handoff) exercised on Deploy 4; real extension connect/SEP-53/on-chain eligibility read/selective disclosure verified; CSP/X-Frame-Options checked | No | Real Freighter extension still not automated for main-app recovery handoff UI or dispute UI |
| Privacy / sensitive data exposure review | Yes | Secret-pattern scan over tracked files: 0 Stellar-secret matches; synthetic packs kept in `/tmp` | Evidence files contain no secret material | No | External privacy/crypto review not performed |
| Fixes from internal findings | Yes — direct `extendFootprintTtl` TTL renewal with sequential keeper; `issuer_suspended` backend status; bounded event lookback; ESLint flat configs; SDK/UI dual-auth recovery implemented; app dispute UI implemented; selective disclosure implemented and bounded | Covered by unit/contract/backend/SDK/app tests | SDK dual-auth recovery all-in-one and handoff paths verified on Deploy 4 (state restored); TTL keeper rehearsal 11/11 SUCCESS on Deploy 4; real-extension lending gateway flow run on D4 | No | Real Freighter extension automated E2E for recovery handoff/dispute UI; TTL archival/restore drill not rehearsed |
| Dependency posture | Yes | Runtime `npm audit --omit=dev`: 0 vulnerabilities across all seven packages; full-tree `--audit-level=high` passes (moderate Jest-transitive advisories only in sdk/backend/app) | N/A | No | Rust host-only advisories documented in `SECURITY_REVIEW.md` |
| Security review package and threat model | Yes — `SECURITY_REVIEW_PACKAGE.md`, `docs/privacy-threat-model.md`, `docs/security-audit-package.md` | N/A | N/A | No | External reviewer deliverable requested in package section 12 |

### Objective 5 — External Stellar ecosystem integration

| Capability | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Complete working external integration | Yes — SDK-only lending CLI and web gateway in `examples/lending-credit` | Yes | Yes — against Deployment 4 | No | Lender-specific credit/loan logic intentionally out of scope |
| Freighter connect and user authentication | Yes — wallet adapter + SEP-53 challenge/sign/verify | Unit tests; mocked bridge Playwright 2/2; real Freighter/Varial 5.54.0 extension run | Yes — real extension connect, SEP-53 sign-in, on-chain policy verdict and selective disclosure against Deployment 4 | No | Current D4 real-extension policy verdict is rejection (soulbound token recovered); positive verdict covered by earlier CLI/mock evidence |
| Retrieval / verification of credentials via SDK | Yes — `IdentityAggregatorClient`, `CredentialRegistryClient`, `ReputationScoreClient` | Yes (SDK + lending tests) | Yes — KYC/RESIDENCY valid, TEMP expired rejected | No | — |
| Credential status validation | Yes — valid/expired/issuer_suspended/absent | Yes | Yes — statuses read live; failure paths tested and contract drill confirmed ineligible after revocation/expiry/suspension | No | — |
| Reputation check per documented rules | Yes — score ≥500, freshness ≤7 days/on-chain max, quorum ≥2/min, dispute check | Yes (22 tests cover accept/reject cases) | Yes — score 727, quorum 2/2, fresh 1050 s, no dispute → eligible | No | — |
| Accept valid credentials / reject invalid | Yes | Yes (unit tests + loan policy tests) | Yes — eligible borrower CLI exit 0 + browser approved verdict; negative states via tests/lifecycle drill | No | — |
| Meaningful verification results displayed | Yes — CLI JSON + browser panels/verdict/disclosed claims | Yes | Yes — CLI JSON `deployment4-lending-cli.json`; browser screenshots `deployment4-lending-eligible.png`, `deployment4-disclosure-verified.png` | No | — |
| Testnet evidence recorded | Yes — `EXTERNAL_ECOSYSTEM_INTEGRATION.md`, evidence files and screenshots | N/A | Yes — including real Freighter/Varial 5.54.0 extension run: connect, SEP-53, negative eligibility read at current D4 state, disclosure accepted with only `kycLevel` and `country` | No | Positive eligible verdict with real extension not recaptured after D4 token recovery; recovery/dispute UI real-extension flows not automated |
| Reusable SDK example and developer docs | Yes — READMEs and `docs/DEVELOPER_INTEGRATION_GUIDE.md` | Yes | Yes | No | SDK not published to npm; consume from repo build |

## 3. Verification summary (final clean runs)

Raw transcripts are in `docs/evidence/`.

| Check | Command | Result | Evidence |
|---|---|---|---|
| Full local acceptance run (2026-12-14) | fmt/clippy/cargo test/wasm check; SDK lint/build/coverage; backend, app lint/unit/coverage/E2E; lending root/web lint/typecheck/unit/build; dao and verifier examples | Exit 0: contracts 123 passed (3 ignored), 5/5 WASM match; SDK 8 suites/63 passed (1 opt-in skipped); backend 14 suites/133 passed; app 9 suites/53 passed + 4 Playwright; lending root 22 + web 6; dao 15; verifier 10 | [`full-local-acceptance-2026-12-14.txt`](docs/evidence/full-local-acceptance-2026-12-14.txt) |
| Contracts format | `cargo fmt --all -- --check` | Pass | [`deployment4-contracts-verification.txt`](docs/evidence/deployment4-contracts-verification.txt) |
| Contracts clippy | `cargo clippy --workspace --all-targets -- -D warnings` | Pass, no warnings | same |
| Contract unit tests | `cargo test --workspace` | **123 passed**, 0 failed, 3 ignored (gas benchmarks) | same |
| WASM manifest | `./scripts/build-wasm.sh --check` | All 5 artifacts match manifest | same |
| SDK lint | `npm run lint` | Pass | [`dual-auth-verification.txt`](docs/evidence/dual-auth-verification.txt) |
| SDK lint/build/tests | `npm run lint && npm run build && npx jest --runInBand --testPathIgnorePatterns=testnet.integration` | Lint pass; build pass; 8 suites, **63 passed** (opt-in Testnet integration suite not run) | [`ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt), earlier transcript in `dual-auth-verification.txt` |
| Backend tests | `npm test -- --runInBand` | 14 suites, **133 passed** | [`ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt) |
| Main app lint/tests/build | `npm run lint && npm test -- --runInBand && npm run build` | Lint pass; 9 suites, **53 passed**; production build pass | [`ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt) |
| Main app browser E2E | `npm run test:e2e` (Playwright) | **4 passed** in 14.8 s | [`ttl-dispute-verification-2026-12-14.txt`](docs/evidence/ttl-dispute-verification-2026-12-14.txt) |
| SDK dual-auth recovery rehearsal (Testnet D4) | `node scripts/deployment4-sdk-dual-auth-recovery.mjs` | All recorded txs SUCCESS; final token holder unchanged, no pending recovery | [`deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json), [`deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt) |
| TTL keeper rehearsal (Testnet D4) | `npm run keeper` with `TTL_KEEPER_EXTEND_TO=130000` and D4 index | **11/11 probes SUCCESS**, ledgers 6249313–6249323; 15 existing entries extended +5,019 to +10,165 ledgers | [`deployment4-ttl-keeper-rehearsal.json`](docs/evidence/deployment4-ttl-keeper-rehearsal.json), [`deployment4-ttl-keeper-rehearsal.txt`](docs/evidence/deployment4-ttl-keeper-rehearsal.txt) |
| Lending root tests | `cd examples/lending-credit && npm test` | **22 passed** | [`deployment4-npm-verification.txt`](docs/evidence/deployment4-npm-verification.txt) |
| Lending web lint/typecheck/tests/build | `npm run lint && npm run typecheck && npm test && npm run build` | Lint/typecheck pass; web unit tests pass; build pass | same |
| Lending web browser E2E | Production build + Playwright, mocked Freighter bridge, Deployment 4 | **2 passed** in 15.8 s | [`deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt) |
| Lending CLI live check | `node src/index.mjs <borrower>` against Deployment 4 | Exit 0, `eligible: true` | [`deployment4-lending-cli.json`](docs/evidence/deployment4-lending-cli.json) |
| DAO governance example | `npm test` | **15 passed** | [`deployment4-examples-verification.txt`](docs/evidence/deployment4-examples-verification.txt), final npm transcript |
| Identity verifier example | `npm test` | **10 passed** | same |
| Runtime dependency audit | `npm audit --omit=dev --audit-level=high` (7 packages) | **0 vulnerabilities** each | [`deployment4-npm-verification.txt`](docs/evidence/deployment4-npm-verification.txt) |
| Full dependency audit gate | `npm audit --audit-level=high` (7 packages) | Exit 0; only moderate dev-transitive advisories in sdk/backend/app (18–19) | same |
| Real Freighter extension (lending web, D4) | Official Freighter/Varial 5.54.0 loaded in Playwright; connect, SEP-53 sign-in, on-chain eligibility read, selective disclosure | Connect + auth succeeded; policy rejected (no soulbound token after D4 recovery), credential/score checks passed; disclosure accepted with only `kycLevel` and `country` | [`deployment4-real-freighter-extension-flow.txt`](docs/evidence/deployment4-real-freighter-extension-flow.txt), [`deployment4-real-freighter-eligibility-rejected.png`](docs/screenshots/deployment4-real-freighter-eligibility-rejected.png), [`deployment4-real-freighter-disclosure.png`](docs/screenshots/deployment4-real-freighter-disclosure.png) |
| Read-only live checks | `verify-testnet-evidence.sh`, `check-admin-posture.sh --require 2`, `verify-testnet-reads.mjs` (D3/D4), hosted `/health` + `/v1/contracts` | 5/5 D3 WASM hashes, admin posture PASS, 11/11 reads on both deployments, hosted services HTTP 200 serving D3 IDs | [`readonly-testnet-and-dependency-checks-2026-12-14.txt`](docs/evidence/readonly-testnet-and-dependency-checks-2026-12-14.txt) |
| Secret scan | Pattern scan of tracked/untracked source and evidence files for Stellar secret keys | 0 matches | `SECURITY_REVIEW_PACKAGE.md` section 8 |

## 4. Deployment and evidence integrity

- **Deployment 3** remains the live hosted deployment (Vercel frontend, Render
  read-only API): 2-of-3 admin account with thresholds 2/2/2, master weight 0,
  timelock admin of the four protocol contracts. All three admin signer keys
  were generated in this project workspace, so custody is **not independent**.
  Deployment 3 contracts and services were not modified in this pass.
- **Deployment 4** is a fresh single-admin validation deployment from current
  source used for lifecycle, oracle, selective-disclosure and external
  integration evidence. It is **not** governance-equivalent to Deployment 3,
  and hosted services do not point at it. Public IDs, uploaded raw WASM hashes
  and manifest hashes are recorded in
  [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).
- Deployment 4 raw uploaded WASM hashes differ from the remapped manifest
  hashes because deployment remapping changes the bytes; both sets are recorded
  separately rather than reconciled by editing.
- Transaction evidence files were generated by scripts and copied from command
  output; every claimed SUCCESS/FAILED status comes from Soroban RPC
  `getTransaction` checks. Negative tests include both simulation rejections
  and included failed transactions.
- Synthetic credential pack and salts used for tests lived under `/tmp` and are
  not in the repository; evidence files and screenshots were checked for
  secrets.
- Read-only live recheck on 2026-12-14 verified all five Deployment 3 WASM
  hashes through Stellar Expert, the 2-of-3 admin posture (3 weight-1 signers,
  thresholds 2/2/2, master weight 0), 11/11 SDK reads on Deployment 3 and
  Deployment 4, 34/34 Deployment 4 transaction statuses including recovery
  completion, hosted frontend HTTP 200 with Deployment 3 IDs in the served
  HTML, and hosted backend `/health` and `/v1/contracts` serving Deployment 3;
  see [`docs/evidence/deployment-readonly-recheck-2026-12-14.txt`](docs/evidence/deployment-readonly-recheck-2026-12-14.txt).
- A subsequent SDK dual-auth recovery rehearsal on Deployment 4 executed the
  all-in-one and browser-style handoff flows with real transactions
  (`e3c7fec8…` begin / `ee09c648…` cancel; `26e92658…` handoff begin /
  `16180188…` cancel; all SUCCESS) and cancelled both requests as old owner so
  the token holder remained `GDYDMC5T…W2TR` with no pending recovery. See
  [`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](docs/evidence/deployment4-sdk-dual-auth-recovery.json)
  and the transcript
  [`docs/evidence/deployment4-sdk-dual-auth-recovery.txt`](docs/evidence/deployment4-sdk-dual-auth-recovery.txt).
- A TTL keeper rehearsal on Deployment 4 submitted 11 real `extendFootprintTtl`
  transactions through the SDK `extendTtl` methods (all SUCCESS, ledgers
  6249313–6249323); before/after `getLedgerEntries` snapshots show 15 existing
  entries extended by +5,019 to +10,165 ledgers. See
  [`docs/evidence/deployment4-ttl-keeper-rehearsal.json`](docs/evidence/deployment4-ttl-keeper-rehearsal.json)
  and [`docs/evidence/deployment4-ttl-keeper-rehearsal.txt`](docs/evidence/deployment4-ttl-keeper-rehearsal.txt).
- The main app now includes the dispute workflow controls with helper/component
  tests; lint, 53 unit tests, production build and 4 Playwright smoke tests
  pass (`docs/evidence/ttl-dispute-verification-2026-12-14.txt`). The dispute
  flow itself was not driven through the real Freighter extension.
- The real Freighter/Varial 5.54.0 extension was loaded in a temporary
  Playwright profile and driven against the lending web gateway configured for
  Deployment 4: connect, SEP-53 sign-in, on-chain policy evaluation and a
  selective-disclosure presentation all worked. At the current Deployment 4
  state the borrower `GBA2...GDNP` was rejected only on the identity check
  (no soulbound token, because the lifecycle drill recovered it to the new
  owner), while KYC/RESIDENCY/scores/quorum passed; disclosure was accepted
  with only `kycLevel` and `country` revealed. See
  [`docs/evidence/deployment4-real-freighter-extension-flow.txt`](docs/evidence/deployment4-real-freighter-extension-flow.txt)
  and the two `deployment4-real-freighter-*.png` screenshots.

## 5. Identity recovery completion status

Recovery request 2 was created on Deployment 4 at `requestedAt = 1797264943`
(2026-12-14T16:15:43Z) with `executableAt = 1797268543`
(2026-12-14T17:15:43Z) under the contract-enforced one-hour minimum delay. An
early `complete_recovery` attempt before the delay was rejected by the contract
(`HostError: Error(WasmVm, InvalidAction)`). After the delay, completion
transaction
`2f6536daba42f862b4e9a20cb7cbf7231ef1af6234a24fb2008390f15e54cb2a`
succeeded at ledger 6248983 (`SUCCESS`), verified read-only via Soroban RPC.

Final state: `oldOwnerHasToken = false`, `newOwnerHasToken = true`, new owner
`GDYDMC5TSALMH6WDBZOB4YCEH3AJIKAZ3A776UQBFSPDPUC5DZHCW2TR` holds the token with
preserved `uri: "ipfs://oir-deployment4-identity"` and
`issuedAt = 1797264773`, and pending recovery is cleared. Evidence:
[`docs/evidence/deployment4-recovery-evidence.json`](docs/evidence/deployment4-recovery-evidence.json)
and the recheck addendum in
[`docs/evidence/deployment-readonly-recheck-2026-12-14.txt`](docs/evidence/deployment-readonly-recheck-2026-12-14.txt).

## 6. Remaining blockers and open risks

Ordered by importance for production/Mainnet readiness. None of these should be
interpreted as resolved by this pass.

| # | Blocker / risk | Severity for production | Current status | Required next step |
|---|---|---|---|---|
| 1 | **No independent security audit** of contracts, backend, cryptography or frontends | High | Not performed | Commission external review; see deliverable request in `SECURITY_REVIEW_PACKAGE.md` |
| 2 | **Oracle operators are not independent**; both keys project-controlled on D3 and D4 | High | Not achieved | Recruit ≥3 independent operators, separate custody/data pipelines, raise quorum, publish methodology/evidence |
| 3 | **Admin custody not independent**; D3 2-of-3 keys held in this workspace; D4 single-admin validation only | High | Not resolved | Move signer keys to independent custodians/hardware; redesign D4 as governance-equivalent if it is to persist |
| 4 | **Selective disclosure is custom, hash-based, not zero-knowledge**; `InMemoryChallengeStore`; established standards qualitatively evaluated but not adopted/interoperability-tested | Medium–High | Implemented and tested; limitations and 2.1 comparison documented | External crypto review; migrate to SD-JWT VC/BBS+/ZK as appropriate; durable shared challenge store |
| 5 | **Real Freighter extension not automated for recovery handoff/dispute UI; current lending real-extension run shows the negative eligibility state** | Medium (evidence gap) | Real 5.54.0 extension run exercised lending gateway connect, SEP-53, on-chain reads and selective disclosure (accepted); mocked bridge, SDK handoff and dispute helper tests pass; main-app extension evidence exists for other flows | Run real-extension E2E for main-app recovery handoff and dispute UI; optionally recapture a positive eligible account with the extension using a controlled test-only setup |
| 6 | **Hosted services remain on Deployment 3**; D4 not governance-equivalent; no secrets to switch | Medium | Documented | Complete Deployment 4 (or successor) governance hardening, then migrate services with verified secrets |
| 7 | **Event history window limited** (~10,000 ledgers on public Testnet); discovery is recent activity, not lifetime history | Medium | Documented; bounded constants; `credential_types` getter exists | Use RPC archive/indexer for full history; keep getter-based reads |
| 8 | **TTL keeper not scheduled; live archival/restore drill not rehearsed**; keeper now submits direct `extendFootprintTtl` txs | Medium | Unit tested and live-rehearsed on Deployment 4 (11/11 SUCCESS, 15 entries extended); no archival/restore drill or schedule | Schedule keeper and rehearse archival/restore and recovery on Testnet |
| 9 | **SDK not published to npm**; consumers must build from repository | Low–Medium | Documented | Publish package/versioning once audit and API stability done |
| 10 | **No Mainnet deployment**; Mainnet opt-in guard remains | Scope decision | Testnet only | Complete audit, governance, oracle independence and operational rehearsals first |
| 11 | **Rust host-only dependency advisories** documented in `SECURITY_REVIEW.md`; no formal fuzzing/threat-model workshop beyond property tests | Low–Medium | Documented | Revisit dependencies and add fuzzing before production |

Resolved or addressed in this pass (for traceability): TTL renewal now uses
direct `extendFootprintTtl` transactions with a sequential keeper and was
live-rehearsed on Deployment 4 (11/11 SUCCESS; scheduling/archival drill remains
in item 8); backend reports `issuer_suspended` instead of `valid`; event
lookback default/cap corrected and documented; ESLint 10 flat configs added for
app/web and wired into CI; SDK/UI dual-auth recovery implemented and
Testnet-rehearsed (real-extension automation remains for recovery handoff/dispute UI in item 5; lending gateway extension run captured); app dispute UI
implemented and unit tested; selective disclosure implemented with explicit
non-ZK limitations; external lending CLI/web integration built and verified;
required documentation created; contracts verified 123 tests with WASM manifest
match.

## 7. Reproduction

From repository root:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build-wasm.sh --check

cd sdk && npm ci && npm run lint && npm run build && npm run test:coverage -- --runInBand
cd ../backend && npm ci && npm test
cd ../app && npm ci && npm run lint && npm test && npm run build && npm run test:e2e
cd ../examples/lending-credit && npm ci && npm test
cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build
```

Browser E2E for the lending gateway requires a funded Testnet wallet secret and
synthetic credential pack supplied via environment variables; see
[`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md)
section 6. Deployment 4 live scripts and read-only checks are listed in
[`SECURITY_REVIEW_PACKAGE.md`](SECURITY_REVIEW_PACKAGE.md) section 11.

## 8. Readiness verdict

- **Engineering acceptance on Testnet:** All five objectives have working,
  tested implementations with recorded Testnet evidence and honest limitations.
  The repository now contains complete lifecycle, oracle, selective-disclosure,
  security-review-package and external-integration artifacts.
- **Production/Mainnet readiness:** **Not ready.** No independent audit,
  non-independent oracle operators and admin custody, a custom non-ZK
  disclosure scheme, real-extension recovery/dispute UI gap, limited hosted Deployment 3
  alignment, and unrehearsed operational failure scenarios remain.
- **Independently validated:** **No.** Until an external party issues a report,
  every claim in this repository is an internal engineering claim.
