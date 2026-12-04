# Architecture

## Overview

The system is composed of four Soroban contracts, a TypeScript SDK, an oracle
service, and a Next.js reference frontend.

```text
┌─────────────────────────────────────────────────────┐
│                Next.js + Freighter                  │
│         (profile, registration, issuance)           │
└────────────────────────┬────────────────────────────┘
                         │  @stellar-identity/sdk
              ┌──────────▼──────────┐
              │  identity-aggregator │  ← single read entry point
              └──┬──────┬──────┬───┘
                 │      │      │
    ┌────────────▼─┐ ┌──▼──────▼──────┐ ┌──────────────────┐
    │  soulbound-   │ │  credential-   │ │  reputation-     │
    │  token        │ │  registry      │ │  score           │
    └───────────────┘ └────────────────┘ └──────────────────┘
              ▲               ▲                    ▲
              │               │                    │
        admin mint      whitelisted issuer   whitelisted oracle
```

## Contracts

### soulbound-token

- One token per address, enforced on mint.
- Transfer is permanently disabled (`transfer` reverts, `locked` is true).
- Admin-only mint and revoke.
- Stores a DID/metadata URI and issuance timestamp.
- `has(owner)` is the non-panicking existence check used by the aggregator.
- `initialize` requires admin authorization and is single-use.

### credential-registry

- Admin whitelists issuers (`add_issuer`, `remove_issuer`).
- Credentials are keyed by `(subject, credential_type)`.
- A credential stores issuer, subject, type, 32-byte content hash, issuance
  time, and optional expiry (0 = no expiry).
- A different whitelisted issuer cannot overwrite an existing credential; only
  the original issuer can update it.
- Self-issued credentials are rejected.
- `verify` returns true only for unexpired credentials.
- `credential_count` counts only active (unexpired) credentials.
- `revoke` is callable by the original issuer or admin.
- Revocation removes the credential and the subject-type index entry.

### reputation-score

- Admin whitelists oracles and sets `min_oracles` (default 1).
- Each oracle submits five values, each clamped to [0, 100]; each oracle's
  latest submission is stored separately.
- Weights (basis points): credentials 300, tx volume 250, account age 150,
  governance 150, DeFi 150 (sum 1000).
- `score` is the median of each signal across authorized oracle submissions,
  then the weighted result clamped to [0, 1000].
- Unknown subjects or fewer than `min_oracles` submissions return 0.
- Duplicate submissions by the same oracle replace that oracle's previous values.
- Removing an oracle deletes its stored submissions and subjects.
- A majority of compromised oracles can still move the median; quorum removes
  single-oracle control but not majority collusion.

### identity-aggregator

- Stores sibling contract addresses (admin can rotate them).
- `profile(subject)` cross-calls:
  - soulbound-token `has`
  - credential-registry `credential_count`
  - reputation-score `score`
- `has_token(subject)` is a quick soulbound check.
- Interfaces are declared locally with `#[contractclient]`, so sibling crates are
  not linked into the aggregator WASM.

### Storage and TTL

All contracts use instance storage for admin/config and persistent storage for
per-subject state. Reads and writes bump TTL with a 100-ledger threshold and
100,000-ledger extension. If Soroban RPC reports that entries must be restored,
the SDK fails with an explicit restore-required error rather than reporting a
false zero.

### Authorization

- `initialize`, `add_issuer`, `remove_issuer`, `add_oracle`, `remove_oracle`,
  `update_contract`, `mint`, `revoke`, `issue`, and `submit_signals` call
  `require_auth` on the expected address.
- Admin actions require the admin account's authorization. The admin can be a
  Stellar multisig account; see `docs/multisig-admin.md` and
  `scripts/setup-multisig-admin.sh` for a 2-of-3 setup. The live Testnet admin
  is still a single key, so the multisig migration is an operational blocker.

## Scoring model

```text
weighted = tx*250 + credentials*300 + governance*150 + account_age*150 + defi*150
score    = min(weighted / 100, 1000)
```

Every input is clamped to [0,100] before storage. Integer division truncates;
this is intentional and documented.

## SDK

`@stellar-identity/sdk` exposes four typed clients and a shared base:

- Reads use `simulateTransaction` with `config.sourceAccount`; no signature is
  required.
- Writes build a transaction, call `prepareTransaction` (simulation + footprint +
  resource fees), ask a signer to sign, submit, then poll `getTransaction`
  until `SUCCESS`/`FAILED` or timeout.
- `KeypairSigner` is for backend/scripts and is exported only from the root
  entry. Browser code imports `@stellar-identity/sdk/browser`, which omits it
  and the `signer` module entirely; `FreighterSigner` is the browser adapter.
- Contract values use snake_case; the SDK converts them to camelCase types.
- Simulation/submission/confirmation errors throw; `get` returns null when a
  `has` pre-check says the record does not exist.

## Oracle service

- Horizon reads have timeouts and bounded retries with backoff.
- Transactions paginate up to 500; operations up to 200.
- Account age comes from the first transaction's `created_at`, not
  `last_modified_time`.
- Credential count is read from the credential registry via the SDK.
- Governance is a `manage_data` prefix proxy (`gov`/`vote`), documented as a
  heuristic.
- Oracle writes require `ORACLE_API_KEY` and sign with `ORACLE_SECRET`.
- Issuer/oracle management requires `ADMIN_API_KEY` and signs with
  `ADMIN_SECRET`.
- Every route except `/health` is rate limited. The store is in-memory by
  default or Redis-backed for multiple replicas, and `TRUST_PROXY` must name
  the proxies actually deployed.
- Writes are not idempotent yet; a retried submission can submit twice (the
  contract keeps only the oracle's latest submission).

## Frontend

- Freighter connect/restore/disconnect.
- Reads the aggregated profile and signal breakdown.
- Admin can mint an identity; issuer can issue/revoke a credential; any user can
  verify.
- Every write shows pending/success/error with transaction hash and ledger.
- The admin/issuer role is enforced by the contracts, not the UI.
- The app imports the browser SDK entry; the bundle contains no reference to
  the SDK's `signer` module or `node:crypto`. The upstream
  `@stellar/stellar-sdk/contract` package still ships a `KeypairSigner` symbol,
  but no Node crypto module is pulled in.
- A nonce-based CSP is emitted per document by `src/proxy.ts`, and the network
  guard refuses Mainnet without an explicit build-time opt-in.

## Testnet evidence

See [`testnet-deployment.md`](./testnet-deployment.md). The single-oracle
lifecycle ran `mint → issue → verify → submit → profile → revoke` and produced
a 662 score, 1 active credential, then 0 after revocation. The quorum upgrade
now runs with two oracles and returns the median score 637 for the same subject.
