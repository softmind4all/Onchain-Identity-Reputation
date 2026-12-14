# Architecture

## Overview

The system is composed of five Soroban contracts (four protocol contracts plus
the timelock controller), a TypeScript SDK, an oracle backend service, a Next.js
reference frontend, and an external lending integration example (CLI + web).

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
- Stores a DID/metadata URI (max 512 bytes) and issuance timestamp.
- `has(owner)` is the non-panicking existence check used by the aggregator.
- `initialize` requires admin authorization and is single-use.
- Delayed recovery: `begin_recovery(old,new)` requires **both** admin and new
  owner authorization; `cancel_recovery` by old owner or admin;
  `complete_recovery` by admin only after the delay (default 7 days, bounded
  1 hour–365 days), moving the token preserving URI and issue time. Recovery is
  admin-initiated and not trustless.

### credential-registry

- Admin whitelists issuers (`add_issuer`, `remove_issuer`).
- Credentials are keyed by `(subject, credential_type)`.
- A credential stores issuer, subject, type, 32-byte content hash, issuance
  time, and optional expiry (0 = no expiry).
- A different whitelisted issuer cannot overwrite an **active** credential;
  only the original issuer can update it. Once it has expired (and is already
  invalid), another whitelisted issuer may replace it, so a removed or
  unavailable issuer cannot permanently block the credential type.
- Self-issued credentials are rejected.
- `verify` returns true only for unexpired credentials from a non-suspended
  issuer.
- Credential type length is capped at 64 bytes.
- `credential_types(subject)` returns stored types, skipping revoked entries but
  including expired entries (expired records remain stored).
- `renew(issuer, subject, type, new_expires_at)` is callable only by the
  original issuer if still whitelisted and not suspended; must be in the future
  (0 = no expiry) and keeps issued time/content hash.
- `suspend_issuer` / `resume_issuer` (admin) make credentials verify false and
  remove them from active count until resumed. `remove_issuer` only blocks new
  issuance and renewal.
- `credential_count` counts only active (unexpired, non-suspended-issuer)
  credentials.
- `revoke` is callable by the original issuer or admin.
- Revocation removes the credential and the subject-type index entry.
- ABI `version()` is 2.

### reputation-score

- Admin whitelists oracles and sets `min_oracles`, `max_signal_age`,
  `dispute_window`, optional credential-registry binding, and oracle provenance
  (operator name + record URL). `version()` is 4.
- Each oracle submits five values, each clamped to [0, 100], plus a monotonic
  nonce, evidence hash and evidence URI. Duplicate evidence hashes are rejected
  and replay of a used nonce is rejected. Each oracle's latest submission is
  stored separately and score history is recorded.
- Weights (basis points): credentials 300, tx volume 250, account age 150,
  governance 150, DeFi 150 (sum 1000); exposed by `weights()`.
- `score` is the median of each signal across **fresh** authorized oracle
  submissions (older than `max_signal_age` are ignored), then the weighted result
  clamped to [0, 1000] (`floor(weighted/100)`).
- When a credential registry is bound, the credential signal is capped at
  `floor(100 * active / (active + 20))`, tying score to live registry state on
  the next submission.
- Unknown subjects or fewer than `min_oracles` submissions return 0.
- Removing an oracle deletes its stored submissions; re-adding starts fresh.
- Disputes: a subject can open a challenge; score returns 0 while disputed and
  submissions are rejected; admin resolves (optionally with corrected signals),
  recording a correction entry with reason/evidence/prior/new score.
- A majority of compromised oracles can still move the median; quorum removes
  single-oracle control but not majority collusion. Both live oracles are
  project-operated.

### identity-aggregator

- Stores sibling contract addresses (admin can rotate them);
  `transfer_admin` and `update_contract` publish `setadmin` / `setcfg` events.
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

**Caveat (verified 2026-12-07):** 100,000 ledgers is roughly 5.8 days at a 5 s
ledger close. A credential or token that nobody reads or writes for that long
can archive, and `credential_count` does not bump each credential key it scans.
Production needs either a longer `TTL_EXTEND_TO`, a keeper that touches state,
and/or automatic restore in the client. This is a source change that requires a
redeploy; the policy is not admin-tunable today. A TTL keeper
(`backend/src/ttl-keeper.js`, `npm run keeper`) submits sequential signed
`extendFootprintTtl` transactions; it is unit tested and live-rehearsed on
Deployment 4 (11/11 SUCCESS), with scheduling and an archival/restore drill
still open. Design notes and manual restore steps are in
[`ttl-keeper.md`](ttl-keeper.md).

### Authorization

- Contract entry points call `require_auth` on the expected address: admin
  methods, issuer/oracle management, issuance, renewal, revocation, suspension/
  resume, oracle submissions, disputes, and recovery (dual-auth begin).
- Admin actions require the admin account's authorization. Deployment 3 (live
  hosted services) has a 2-of-3 admin account (thresholds 2/2/2, master weight 0)
  and the timelock controller as admin of all four protocol contracts with a
  24-hour delay. The three signer keys were generated in the same workspace, so
  custody independence is not yet achieved.
- Deployment 4 is a fresh single-admin validation deployment used for the
  lifecycle and external integration evidence; it is not governance-equivalent
  to Deployment 3.

## Scoring model

```text
weighted = tx*250 + credentials*300 + governance*150 + account_age*150 + defi*150
score    = min(weighted / 100, 1000)
```

Every input is clamped to [0,100] before storage. Integer division truncates;
this is intentional and documented.

The input to the contract is the **already-normalized 0–100 signal**, not a raw
count. See [`scoring-model.md`](./scoring-model.md) for the verified formula, a
per-signal gameability analysis, and a proposed cost-weighted/decaying model.

## Privacy and selective disclosure

Everything written to these contracts is public and effectively permanent;
revocation changes current state but does not erase events or off-chain
documents. Credential commitments should be salted and domain-separated by the
issuer even though the contract only checks length.

Selective disclosure is implemented in the SDK (`oir.sd.v1` Merkle claim
commitments, `oir.pres.v1` presentation, `oir.chal.v1` verifier challenge,
SEP-53 holder signature, single-use challenge store, requirement evaluation,
on-chain resolver). It is a custom hash-based scheme, **not zero-knowledge**
(disclosed values are revealed), and has not been externally reviewed. See
[`privacy-threat-model.md`](./privacy-threat-model.md),
[`SELECTIVE_DISCLOSURE_EVIDENCE.md`](../SELECTIVE_DISCLOSURE_EVIDENCE.md) and the
architectural notes in [`docs/DEVELOPER_INTEGRATION_GUIDE.md`](DEVELOPER_INTEGRATION_GUIDE.md).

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
- SDK also exposes `getTransactionStatus`, credential discovery/address history
  from recent contract events (`discoverCredentialTypes`, `getAddressHistory`),
  recovery methods, renewal/suspension methods, and disclosure primitives. Event
  history is bounded by the RPC rolling window (observed ~10,000 ledgers on
  public SDF Testnet).
- Recovery `begin_recovery` dual auth is supported through `Signer.signAuthEntry`:
  `beginRecovery` accepts a `newOwnerSigner`, and
  `prepareBeginRecovery`/`signBeginRecoveryAuth`/`submitBeginRecovery` provide
  the browser handoff used by the app. Freighter's `signAuthEntry` is wired in
  `app/src/lib/freighter.ts`. Deployment 3's timelock admin means admin calls
  there are scheduled through the timelock; direct admin handoff applies to
  direct-admin deployments such as Deployment 4.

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
- `POST /signals/:address` supports an `Idempotency-Key` header: a completed
  result is replayed for `IDEMPOTENCY_TTL_MS` (default 5 minutes), an in-flight
  duplicate returns 409, and a 5xx is not cached so it can be retried. The
  store is per process; a multi-replica deployment needs a shared store.
- Every submission and idempotency outcome emits one JSON audit line on stdout
  with no secret material. There is no metrics endpoint or alerting yet.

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

See [`../TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md)
(canonical) and [`testnet-deployment.md`](./testnet-deployment.md) (runbook).
Deployment 3 is live with 2-of-3 admin + timelock. Deployment 4 is the
single-admin validation deployment used for the full 2026-12-14 lifecycle drill
(mint, issue/verify/revoke/renew, suspension/resume, expiry, recovery,
reputation quorum/protection/dispute/correction, selective disclosure) — see
[`../IDENTITY_LIFECYCLE_EVIDENCE.md`](../IDENTITY_LIFECYCLE_EVIDENCE.md).
