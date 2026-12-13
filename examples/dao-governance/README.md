# Reference application B — DAO / governance integration

A working, read-only integration example for a Stellar DAO. It imports **only**
the published `@stellar-identity/sdk` package. It never imports contract,
backend or frontend internals.

The example shows a transparent voting eligibility decision. Every check, its
result and its reason are printed, so a member can see why a wallet may vote.

The governance proposal is a **mock** and is labelled `mock: true`. This project
does not implement DAO governance. The identity, credential and reputation
reads are real protocol reads.

## Setup

Build the SDK once from the repository root, then install the example:

```bash
cd sdk && npm ci && npm run build
cd ../examples/dao-governance && npm install
```

## Run

```bash
SOULBOUND_CONTRACT=C... \
CREDENTIAL_CONTRACT=C... \
REPUTATION_CONTRACT=C... \
AGGREGATOR_CONTRACT=C... \
STELLAR_SOURCE_ACCOUNT=G... \
npm start -- G... DAO --proposal MOCK-001
```

`npm start -- <member> [credentialType ...] [--proposal MOCK-001]` treats the
public key as the connected wallet. Reads need no signature. Two mock proposals
exist; `MOCK-002` uses a higher score threshold and shows the policy override.

The current Testnet contract IDs are in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../../TESTNET_DEPLOYMENT_EVIDENCE.md).

Exit codes: `0` eligible, `3` ineligible, `1` a read failed, `2` bad usage.

## Policy

| Check | Default | Result |
|---|---|---|
| Soulbound identity | required | no token blocks the vote |
| DAO credential | required | absent, revoked or expired blocks |
| Score | `>= 400` (`MOCK-002`: `>= 600`) | below threshold blocks |
| Signal freshness | `<= 7 days` | stale blocks |
| Oracle quorum | `>= 2` and on-chain `min_oracles` | failed quorum blocks |
| Dispute | open dispute blocks | unknown status is a warning |
| Proposal window | required | outside the window blocks |

The default DAO policy treats an unreadable dispute status as a warning, not as
a clear result, and always reports `disputed: null` in that case. A DAO can
change this to a hard block with `requireKnownDisputeStatus: true`.

## Observed live state (2026-12-13)

- The deployed reputation bytecode predates ABI v3. `dispute()` and
  `max_signal_age()` fail with `Error(WasmVm, MissingValue)`.
- The documented subject's last submission is from 2026-12-03, so the freshness
  check rejects it as stale.
- The app prints `eligible: false` with the exact failed checks. That is the
  policy working, not a broken read.

## Tests

```bash
npm test
```

`test/policy.test.mjs` covers eligible, missing identity, absent or expired
credential, low score, stale signals, open dispute, unknown dispute, closed
proposal and failed quorum. `test/sdk-surface.test.mjs` pins the public SDK
surface. No test needs a network or a funded account.

## What is deliberately not here

- No real governance contract, proposal store or vote tally.
- No wallet signing. Eligibility is a read.
- No claim that reputation equals voting weight or trust.
- No selective disclosure or zero-knowledge proof.
