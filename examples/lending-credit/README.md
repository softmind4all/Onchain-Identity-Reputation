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

## Observed live state (2026-12-13)

- The deployed reputation bytecode predates ABI v3. `dispute()` and
  `max_signal_age()` fail with `Error(WasmVm, MissingValue)`.
- The documented subject's last submission is from 2026-12-03, so the freshness
  check rejects it as stale.
- For that subject the app prints `eligible: false` with the exact failed
  checks. That is the policy working, not a broken read.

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
- No wallet signing. Reading identity and reputation needs no signature.
- No selective disclosure or zero-knowledge proof.
- No claim that a score proves creditworthiness.
