# External Ecosystem Integration — Stellar Lending Reference

**Date:** 2026-12-14
**Network:** Stellar Testnet, Deployment 4 (validation deployment)
**Audit status:** internal engineering verification only; not independently
validated.

## 1. What was built

A complete working external integration in
[`examples/lending-credit`](examples/lending-credit) that behaves like a Stellar
lending gateway consuming the on-chain identity and reputation infrastructure
through **only** the published SDK (`@stellar-identity/sdk`). It does not import
contract, backend or main-app internals.

Two surfaces:

1. **CLI** (`examples/lending-credit/src/index.mjs`, `npm start -- <borrower> ...`)
   — read-only policy evaluation of a wallet against identity, required
   credentials, reputation score, freshness, oracle quorum and dispute status.
2. **Web app** (`examples/lending-credit/web`, Next.js 16.5 / React 19) —
   Freighter wallet connect, SEP-53 sign-in authentication, on-chain reads via
   SDK, eligibility verdict, and a selective-disclosure flow where a holder
   presents only requested claims to the verifier.

The lending policy is illustrative example code, not protocol logic and not a
credit rating. It accepts valid credentials/reputation under documented rules
and rejects revoked, expired, suspended-issuer, stale, disputed, low-score or
quorum-failed states.

## 2. Architecture and reusable SDK usage

```text
Browser (Freighter)
  │ connect / sign SEP-53 / sign presentation
  ▼
examples/lending-credit/web
  ├─ auth-core (SEP-53 challenge, verify policy)
  ├─ reads.ts → IdentityAggregatorClient, CredentialRegistryClient, ReputationScoreClient
  ├─ policy.mjs → evaluateLending (identity, credentials, score, freshness, quorum, dispute)
  └─ disclosure-core / SDK disclosure verifier → PresentationVerifier + on-chain resolver
        │ reads (simulate)              │
        ▼                               ▼
Stellar Testnet Soroban RPC → identity-aggregator → soulbound / credential / reputation contracts
```

The integration uses these public SDK entry points:

- `IdentityAggregatorClient.profile(address)` for `hasSoulbound`,
  `reputationScore`, `credentialCount`.
- `CredentialRegistryClient.credentialStatus(address, type)` for
  `valid` / `expired` / `issuer_suspended` / `absent`, issuer and expiry.
- `ReputationScoreClient.score`, `signals`, `minOracles`, `maxSignalAge`,
  `dispute` plus the weight explanation for auditability.
- `discoverCredentialTypes` fallback when on-chain `credential_types` is
  unavailable (bounded by RPC event window).
- `buildSelectiveCommitment`, `createChallenge`, `createSelectivePresentation`,
  `verifySelectivePresentation`, `PresentationVerifier`,
  `createCredentialResolver`, `verifySep53Signature`.
- Browser entry `@stellar-identity/sdk/browser`; CLI uses root entry.

Wallet authentication is SEP-53: the app creates a challenge, the wallet signs
the message via Freighter, the app verifies the signature against the connected
Stellar public key before enabling the gateway. Reading eligibility requires no
wallet signature beyond that login, consistent with public chain reads.

## 3. Policy rules

From `examples/lending-credit/src/policy.mjs` / web `policy.mjs`:

| Check | Default rule | Failure behavior |
|---|---|---|
| Identity | soulbound token present | ineligible |
| Required credential | `KYC` valid and unexpired | ineligible; UI displays each credential status (valid/expired/suspended/absent) |
| Score | ≥ 500 (contract score 0–1000) | ineligible |
| Freshness | signal age ≤ 604,800 s (7 days) and on-chain `max_signal_age` when readable | ineligible / stale warning |
| Quorum | oracle submissions ≥ 2 and ≥ on-chain `min_oracles` | ineligible |
| Dispute | no open dispute; unknown status is not treated as clear by default | ineligible unless explicitly overridden with compensating control |

The decision includes detailed checks, policy, reputation explanation,
credential list, disclaimer and ABI support flags. CLI exit codes: 0 eligible,
3 ineligible, 1 read failure, 2 usage.

## 4. Live Testnet evidence (Deployment 4)

### 4.1 CLI evidence

Command (public keys/contract IDs from Deployment 4; source account is the
Deployment 4 admin public key used only for simulation):

```bash
cd examples/lending-credit
SOULBOUND_CONTRACT=CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S \
CREDENTIAL_CONTRACT=CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI \
REPUTATION_CONTRACT=CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL \
AGGREGATOR_CONTRACT=CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC \
STELLAR_SOURCE_ACCOUNT=GA6IVKFZXRQ4AH4GSE6J5ERC66BAXHH4T7MQO65EP43ULBGMFFQCKXYX \
node src/index.mjs GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP
```

Observed output (`docs/evidence/deployment4-lending-cli.json`), exit 0:

- `eligible: true`, `checkedAt: 1797266148`
- identity: soulbound identity token present
- credential KYC valid until `1860337054`; RESIDENCY valid (no expiry); TEMP
  expired (`1797265155`) and not counted as eligible
- score 727 (minimum 500), weighted factors: txVolume 100×250, credentialCount
  9×300, governance 100×150, accountAge 100×150, defi 100×150 → 72700 → 727
- freshness 1050 s old (maximum 604800 s)
- quorum 2 submissions (minimum 2)
- dispute: no open dispute
- ABI flags: disputeStatus supported, maxSignalAge supported, credentialTypes
  supported, credentialStatus supported

### 4.2 Browser evidence

[`docs/evidence/deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt)
records 2 Playwright tests passing in 15.8 s against a production build
(`npm run build && npm run start -p 3200`) with Deployment 4 env values:

1. No-wallet smoke: heading, wallet/eligibility/disclosure panels, `X-Frame-Options: DENY`, connect error alert visible.
2. Mocked Freighter bridge: connect wallet (borrower address),
   SEP-53 sign-in showing `Authenticated (SEP-53)`, on-chain eligibility verdict
   `Access approved under policy`, page shows KYC/RESIDENCY and `2 / minimum 2`,
   then selective disclosure:
   - fill off-chain credential pack JSON (synthetic fixture from `/tmp`),
   - claims to disclose `kycLevel, country`,
   - issue challenge → sign & build presentation → verify presentation,
   - verdict `Presentation accepted` containing `"country": "US"` and
     `"kycLevel": 3`, and **not** containing `birthYear` or
     `Synthetic Borrower`.
   Screenshots:
   [`docs/screenshots/deployment4-lending-eligible.png`](docs/screenshots/deployment4-lending-eligible.png)
   and
   [`docs/screenshots/deployment4-disclosure-verified.png`](docs/screenshots/deployment4-disclosure-verified.png).

### 4.3 Real Freighter/Varial extension run (Deployment 4)

On 2026-12-14 the official Freighter/Varial 5.54.0 extension was loaded
unpacked in a temporary Playwright Chromium profile (`/tmp`; not committed) and
driven against the lending gateway configured for Deployment 4 on
`http://localhost:3100`:

- Clicked **Connect Freighter**, approved the extension's `grant-access`
  request for `GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP` on
  `Test Net`; the app displayed the address and `TESTNET`.
- Clicked **Sign in with Freighter**, confirmed the extension `sign-message`
  prompt for the `lending.auth.v1` challenge; the app displayed
  `Authenticated (SEP-53)`.
- The app read Deployment 4 on chain and displayed `Access rejected under
  policy` with one failed check: `identity` (no soulbound identity token).
  `credential:KYC`, `score` (727), `freshness`, `quorum` (2/2) and `dispute`
  checks passed; KYC/RESIDENCY valid, TEMP expired, aggregator score 727. This
  is the current D4 state after the lifecycle drill recovered the borrower's
  soulbound token to the new owner; positive eligibility was captured earlier
  in sections 4.1 and 4.2.
- Issued a challenge, pasted the synthetic off-chain KYC pack from `/tmp`,
  confirmed the extension `sign-message` prompt for `oir.pres.v1`, and verified
  the presentation. The app displayed `Presentation accepted` for the verified
  subject and credential KYC, with only `{"country":"US","kycLevel":3}`
  revealed; hidden claims (`birthYear`, `fullName`) were absent.

Evidence:
[`docs/evidence/deployment4-real-freighter-extension-flow.txt`](docs/evidence/deployment4-real-freighter-extension-flow.txt),
[`docs/screenshots/deployment4-real-freighter-eligibility-rejected.png`](docs/screenshots/deployment4-real-freighter-eligibility-rejected.png),
[`docs/screenshots/deployment4-real-freighter-disclosure.png`](docs/screenshots/deployment4-real-freighter-disclosure.png).
The extension profile password, imported test secret, and pack salts stayed in
`/tmp` and are not in the repository or evidence.

### 4.4 What the browser mock is and is not

The committed Playwright test installs a page-world mock speaking Freighter API
6.0.1's `postMessage` protocol (`FREIGHTER_EXTERNAL_MSG_REQUEST` /
`FREIGHTER_EXTERNAL_MSG_RESPONSE`): connection status, access/public key,
network details, allowed status, and `SUBMIT_BLOB` returning a real SEP-53 or
transaction signature produced in Node from the test keypair. This keeps the
mocked path reproducible in CI and verifies the application's connect/sign/verify
flow plus real Testnet reads; the separate real-extension run in section 4.3
provides extension-level evidence, while the mock itself is not shipped in
production code and exists only in `web/e2e/ui.spec.ts`.

The test secret (`E2E_WALLET_SECRET`) was supplied from the temporary `/tmp`
Deployment 4 key config and is not in the repository. The synthetic credential
pack and its salts were supplied via `E2E_CREDENTIAL_PACK_PATH` from `/tmp`, not
committed; the test clears the pack textarea before taking the disclosure
screenshot.

## 5. Failure-path coverage

Automated local tests cover: eligible, no identity, missing credential, expired
credential, suspended issuer credential status, score below threshold, stale
signals, failed quorum, open dispute, unknown dispute status, no expiry,
wrong-signer/unauthorized rejections (contract/Testnet lifecycle evidence) and
selective-disclosure replay/tamper/missing-claim/expired challenge/suspended
issuer. The Deploy 4 lifecycle drill separately confirmed the lending policy
turns ineligible after credential revocation/expiry/suspension and before
oracle quorum is met.

## 6. Developer documentation and reproduction

- Example README: [`examples/lending-credit/README.md`](examples/lending-credit/README.md)
- Web env defaults: `examples/lending-credit/web/playwright.config.ts` contains
  public Deployment 4 IDs as configurable defaults; override with
  `NEXT_PUBLIC_*` variables (see `web/.env.example`).
- Run unit tests: `cd examples/lending-credit && npm test` (22 tests including
  web unit tests), web lint/typecheck/build/tests recorded in
  [`docs/evidence/deployment4-npm-verification.txt`](docs/evidence/deployment4-npm-verification.txt).
- Run browser E2E locally:

```bash
cd sdk && npm ci && npm run build
cd ../examples/lending-credit/web && npm ci
E2E_WALLET_SECRET=<funded-test-key> \
E2E_CREDENTIAL_PACK_PATH=/path/to/synthetic-pack.json \
E2E_EXPECT_ELIGIBLE=true \
  npx playwright test --reporter=list
```

Without `E2E_WALLET_SECRET`, the connected test generates a random keypair and
funds it with Friendbot; it then expects the default ineligible verdict because
the random account has no Deployment 4 identity/credentials. `E2E_SCREENSHOT`
and `E2E_DISCLOSURE_SCREENSHOT` can be set to capture screenshots.

General SDK integration guidance is in
[`docs/DEVELOPER_INTEGRATION_GUIDE.md`](docs/DEVELOPER_INTEGRATION_GUIDE.md) and
[`sdk/README.md`](sdk/README.md).

## 7. Status and blockers

| Item | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| External lending CLI integration | Yes | Yes | Yes (Deployment 4) | No | Lender-specific credit/loan logic is intentionally out of scope |
| Browser lending gateway with Freighter adapter and SEP-53 auth | Yes | Unit + mocked bridge E2E + real Freighter/Varial 5.54.0 extension run | Yes against Deployment 4 reads; real extension connect/SEP-53/disclosure verified (current policy verdict rejected because token recovered) | No | Positive eligible verdict not recaptured with real extension after D4 token recovery |
| Eligibility policy accept/reject behavior | Yes | Yes | Eligible borrower verified; negative cases via tests/contract drill | No | — |
| Selective-disclosure browser verification | Yes | Yes | Yes (Deployment 4 KYC pack) | No | Custom proof scheme needs external review; in-memory challenge store |
| Reusable SDK example and docs | Yes | Yes | Yes | No | SDK not published to npm; consume from repo build |
| Display of verification results/screenshots | Yes | Yes | Yes | No | — |

No test or transaction evidence in this document was fabricated; every hash and
output is present in the referenced evidence files.
