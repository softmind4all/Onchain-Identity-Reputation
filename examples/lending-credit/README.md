# Reference application A — lending / credit integration

A working, read-only integration example for a Stellar lending application.
It imports **only** the published `@stellar-identity/sdk` package. It does not
import contract, backend or frontend internals.

The example answers the questions a lender must ask before it applies its own
credit policy:

- Does this borrower hold a soulbound identity token?
- Is the required credential present, unexpired and issued by a registry
  issuer?
- What is the reputation score, and which signals produced it?
- Are the oracle signals fresh?
- Is the oracle quorum met?
- Is the score frozen by a dispute, unknown, or clear?

It then applies an **illustrative** policy. The policy is example code, not
protocol logic. The score is behavioural evidence, **not a credit rating or a
guarantee of repayment**.

## Setup

Build the SDK once from the repository root, then install the example:

```bash
cd sdk && npm ci && npm run build
cd ../examples/lending-credit && npm install
```

## Run

```bash
SOULBOUND_CONTRACT=C... \
CREDENTIAL_CONTRACT=C... \
REPUTATION_CONTRACT=C... \
AGGREGATOR_CONTRACT=C... \
STELLAR_SOURCE_ACCOUNT=G... \
npm start -- G... KYC
```

`npm start -- <borrower> [credentialType ...]` treats the public key as the
connected wallet. Reads need no signature. `WALLET_ADDRESS` is accepted instead
of the positional argument.

The current Testnet contract IDs are in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../../TESTNET_DEPLOYMENT_EVIDENCE.md).
`STELLAR_SOURCE_ACCOUNT` must be a public key that exists on Testnet; it is used
only for Soroban simulation.

Exit codes: `0` eligible, `3` ineligible, `1` a read failed, `2` bad usage.

## What the policy checks

| Check | Default | Rejection |
|---|---|---|
| Soulbound identity | required | no token |
| Required credentials | `KYC` | absent, revoked or expired |
| Score | `>= 500` | below threshold |
| Signal freshness | `<= 7 days` | no timestamp or too old |
| Oracle quorum | `>= 2` and on-chain `min_oracles` | fewer submissions |
| Dispute | clear | open dispute, or unknown status |

An unreadable dispute status is **not** treated as "not disputed". The default
policy blocks until the contract can answer. Set
`requireKnownDisputeStatus: false` only with a written compensating control.

## Browser gateway (`web/`)

`web/` is a Next.js lending gateway using the same policy and SDK reads:

- Freighter connect/restore/disconnect and SEP-53 sign-in against the connected
  Stellar account.
- Reads identity, credentials and reputation directly from Testnet through the
  SDK, displays per-check eligibility detail and score factors.
- Selective-disclosure panel: paste an off-chain credential pack (synthetic in
  tests), request claims (for example `kycLevel, country`), issue a verifier
  challenge, sign/build the presentation with Freighter, and verify it with the
  SDK `PresentationVerifier` plus live on-chain credential resolver.

```bash
cd ../.. && cd sdk && npm ci && npm run build
cd ../examples/lending-credit/web && npm ci
npm run dev           # http://localhost:3200
npm run lint && npm run typecheck && npm test && npm run build
npx playwright test   # builds production app; mocked Freighter bridge
```

See the repository [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](../../EXTERNAL_ECOSYSTEM_INTEGRATION.md)
for Deployment 4 live evidence, screenshots and env variables. The committed
Playwright E2E uses a mocked Freighter `postMessage` bridge; a separate
real-extension run with Freighter/Varial 5.54.0 against Deployment 4 (connect,
SEP-53 sign-in, policy read, selective disclosure accepted) is recorded in
[`docs/evidence/deployment4-real-freighter-extension-flow.txt`](../../docs/evidence/deployment4-real-freighter-extension-flow.txt).

## Observed live state (2026-12-14, Deployment 4 validation)

- Earlier on 2026-12-14 Deployment 4 borrower `GBA2GAL…GDNP` was eligible
  (CLI exit 0, score 727, quorum 2/2, KYC valid, no dispute), captured in
  `deployment4-lending-cli.json`.
- After the Deployment 4 recovery drill moved the soulbound token to new owner
  `GDYD…W2TR`, the same borrower now passes credential/score/freshness/quorum/
  dispute checks but fails the identity check (`no soulbound identity token`).
  The real-extension run on 2026-12-14 observed that current rejected verdict;
  use the CLI with a subject that currently holds all required state to see an
  eligible verdict.
- Credential status distinguishes valid KYC/RESIDENCY, expired TEMP, and
  suspended issuer states; a missing/expired/revoked required credential makes
  the policy return `eligible: false` (exit 3).
- Output captured in
  [`docs/evidence/deployment4-lending-cli.json`](../../docs/evidence/deployment4-lending-cli.json).
- The current live hosted services remain on Deployment 3; Deployment 4 is the
  single-admin validation deployment used for this evidence.

## Tests

```bash
npm test
```

`test/policy.test.mjs` covers eligible, stale, disputed, unknown-dispute,
expired, absent, low-score and failed-quorum cases. `test/sdk-surface.test.mjs`
pins the public SDK surface the example depends on. No test needs a network or
a funded account.

## What is deliberately not here

- No loan offer, pricing, repayment or risk model. Those belong to the lender.
- The CLI does no wallet signing; reading identity and reputation needs no
  signature. The browser gateway does SEP-53 login signing and presentation
  signing via Freighter.
- No zero-knowledge proof. The browser gateway's selective disclosure is the
  hash-based `oir.sd.v1` scheme (reveals selected claim values and credential
  metadata); see `SELECTIVE_DISCLOSURE_EVIDENCE.md`.
- No claim that a score proves creditworthiness.
