# Oracle Independence Report

**Date:** 2026-12-14
**Status of independence claim:** **NOT INDEPENDENT.** All oracle keys on
Deployment 3 and Deployment 4 are controlled by the same project/workspace
operator. Do not describe this system as having independent oracle operators.
**Audit status:** no independent audit.

## 1. Executive statement

The protocol contains the mechanisms needed for a multi-oracle reputation
system — oracle authorization, per-oracle submissions, median aggregation,
quorum, freshness, evidence hashes, replay nonces, provenance, duplicate
evidence rejection, removal, disputes and corrections. Those mechanisms are
implemented and were exercised with two distinct oracle keys on Testnet
Deployment 4.

However, **two keys do not mean two independent operators**. Both Deployment 3
oracles and both Deployment 4 oracles were generated and operated from the same
project workspace. There is no independent custody, no separate operator
organization, no independent data pipeline and no on-chain proof of operator
independence. The provenance entries on Deployment 4 explicitly say
"Project-operated oracle A/B (Deployment 4)". Independence is therefore
**not yet completed**.

## 2. What is implemented

| Mechanism | Contract/SDK | Local tests | Testnet Deployment 4 |
|---|---|---|---|
| Oracle allow-list (`add_oracle`, `remove_oracle`, `is_oracle`, `oracles`) | `reputation-score` + SDK | Yes | Yes: add A/B, remove B, re-add B |
| Quorum (`min_oracles`, `set_min_oracles`) | `reputation-score` | Yes (quorum non-increase property test) | Yes: min 2; removing B reduced score to 0 |
| Median aggregation | `reputation-score` | Yes | Yes: two submissions → 727 |
| Weights and transparent formula | `reputation-score` `weights()` / `score()` / `signals()` | Yes | Yes: ABI 4, weights `[250,300,150,150,150]` |
| Per-oracle submission and nonce | `reputation-score` `oracle_submission`, `oracle_nonce` | Yes | Yes: nonces incremented 1 → 2 |
| Evidence provenance (hash + URI) | `reputation-score` | Yes | Yes: `28e5da33…`, `47396a0f…`, `urn:sha256:…` |
| Oracle provenance metadata | `reputation-score` `set_oracle_provenance`, `oracle_provenance` | Yes | Yes: both oracles recorded, both describe project-operated oracles |
| Replay protection | nonce monotonicity | Yes | Replay of A nonce 1 rejected (`InvalidAction`) |
| Duplicate evidence prevention | evidence hash registry | Yes | Reusing A's evidence hash rejected |
| Unauthorized submission | `require_auth` + oracle allow-list | Yes | Non-oracle submission rejected |
| Freshness | `max_signal_age` | Yes | `604800` seconds configured; fresh signals age checked |
| Credential registry binding | `set_credential_registry` caps credential signal | Yes | Score moved to 700 during issuer suspension and back to 727 after resume |
| Remove oracle purges submissions | `remove_oracle` | Yes | After removing B: score 0, count 1, oracleCount 1 |
| Score history | `score_history` | Yes | 3 entries recorded across nonce 1/2 |
| Dispute freezing | `challenge` / `is_disputed` | Yes | Score returned 0 while disputed; new submissions rejected while disputed |
| Resolution + correction record | `resolve_dispute_with_correction` | Yes | Admin-only resolve recorded reason, evidence hash, prior/new score 727 |
| Unauthorized resolve rejection | `require_auth` + admin | Yes | Borrower resolve failed on chain (ledger 6248291) |
| Unauthorized oracle-set change | admin auth | Yes | Borrower `add_oracle` failed on chain (ledger 6248285) |

## 3. Deployment 4 drill details

Evidence:
[`docs/evidence/deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json)
and [`docs/evidence/deployment4-verification.json`](docs/evidence/deployment4-verification.json).

### 3.1 Two authorized oracles, same operator

- Oracle A: `GCXEPQ6PHUO42ZF5B5DWSDY6YYBKWTZDNP2VDTE77ARZPBWYDR7GDWL7`
- Oracle B: `GCHI3B7DJSURAG6TL5CJZ3X3EW7AKWHPC4UUUO2F7JYJQZMTGFVBY56G`
- Both keys were generated in the project workspace and stored in the temporary
  Stellar CLI config used for the deployment. They are not separate custodians.

Submissions used identical normalized signals. The contract takes the median of
each signal across fresh authorized submissions, then applies the transparent
formula:

```text
weighted = txVolume*250 + credentialCount*300 + governanceVotes*150
         + accountAgeDays*150 + defiInteractions*150
score    = min(1000, floor(weighted / 100))
```

Because the credential registry was bound and reported 2 active credentials, the
contract capped the credential signal to `floor(100 * 2 / (2 + 20)) = 9`. Using
100 for the other four signals and 9 for credentials gives
`100*250 + 9*300 + 100*150*3 = 25000 + 2700 + 45000 = 72700` → score **727**.
The drill's `expectedScore` was 727 and the contract returned 727.

### 3.2 Protective behavior observed

| Attempt | Result |
|---|---|
| Oracle A replays nonce 1 | Rejected at simulation (`InvalidAction`) |
| Oracle A submits the same evidence hash again | Rejected at simulation (`InvalidAction`) |
| Non-oracle address submits | Rejected at simulation (`InvalidAction`) |
| Borrower calls `add_oracle` | Transaction included and FAILED on chain, tx `a18b362b44b7a6e135d814134531e124a2674e91ad4522c3b28e8a48c5ca0913`, ledger 6248285 |
| Admin removes B, B submits | Rejected at simulation (`InvalidAction`); score 0, submission count 1 |
| Oracle submits while dispute open | Rejected at simulation (`InvalidAction`) |
| Borrower tries to resolve dispute | Transaction included and FAILED, tx `76f4718b5b257416dd94be3bcbca856ce3dd431293e73c6afd2a06a169baee3c`, ledger 6248291 |
| Admin resolves with correction | SUCCESS, tx `ae325d7a2d9f818fb3d0f187379ea0a9bb99d726501ae2fbce908cfdba13ec90`, correction stored |
| Issuer suspended / resumed | Binding cap applied live: credential signal 0, score 700 while suspended; after resume score 727 with unchanged oracle `updatedAt` |

### 3.3 Provenance and evidence honestly described

Each submission stores an evidence hash and a `urn:sha256:<hex>` URI computed by
the canonical JSON evidence helper. This is provenance metadata, **not** proof
that the underlying off-chain data is true. The helper records canonical JSON
and hashes it; no external attestation or independent data source is verified by
the contract. The contract cannot check that an oracle followed the scoring
methodology or that its Horizon inputs are complete.

## 4. Deployment 3 status

Deployment 3 (the live hosted services) also has two project-run oracles
(`GAPZJAW…IIF34` and `GDXFOOL…RYEL`, both held in the project workspace) with
quorum 2 and provenance recorded. Deployment 3 remains preserved and was not
modified.

Earlier work recorded one live submission producing score 310. That demonstrates
the quorum path works with Deployment 3 bytecode; it does not demonstrate
independence.

## 5. Trust assumptions and threat model

Assumed for the current design:

1. **Admin is honest or multisig-controlled.** On Deployment 3 the admin is a
   2-of-3 account behind a timelock, but all three signer keys were created in
   the same workspace, so custody independence is not achieved. On Deployment 4
   the admin is a single key (validation only).
2. **Oracle keys are honest.** With two oracles and median aggregation, a
   single compromised oracle cannot move the result alone while the other is
   fresh and authorized. Both keys here are project-controlled, so compromise of
   one operator key affects both.
3. **Majority collusion is out of scope.** `min_oracles = 2` prevents one oracle
   from setting the score, but a majority of authorized oracles (2 of 2 here)
   can set any score. Adding more independent operators with a higher quorum is
   required for meaningful decentralization.
4. **Freshness is enforced but not automatic.** Stale submissions older than
   `max_signal_age` are ignored. If fewer than `min_oracles` fresh submissions
   remain, the score is 0. The backend must keep submitting; no on-chain
   scheduler exists.
5. **Off-chain oracle code is trusted for methodology.** The contract checks
   bounds, auth, nonce, duplicate evidence and formula inputs; it does not verify
   Horizon transaction classification, governance heuristics or DeFi venue
   counts. Backend tests cover normalization, but an operator can still submit
   arbitrary in-range values signed by its authorized key.
6. **Credential changes propagate immediately only when the registry is
   bound.** The reputation contract calls `credential_count` on the bound
   credential registry inside every `score()`/`signals()` aggregate read, so
   revocation, expiry and issuer suspension/resume change the credential
   signal (and therefore the score) immediately without a new oracle
   submission. The Deployment 4 drill observed score 700 while the issuer was
   suspended and 727 after resume with oracle `updatedAt` unchanged. If no
   registry is bound, only the oracle-submitted credential signal applies and
   an oracle must resubmit.
7. **Dispute resolution is admin-trusted.** The admin resolves disputes; the
   correction event records a reason and evidence hash but does not enforce that
   the correction is fair. The dispute window freezes score to 0 and blocks
   submissions until resolved.
8. **Event history is bounded.** Public SDF Testnet `getEvents` lookback was
   observed around 10,000 ledgers; older activity may not be discoverable
   through event scanning.

## 6. How independence could be reached (not yet completed)

1. Recruit at least three independent oracle operators with separate legal or
   operational control, separate key custody (hardware wallet or separate HSM),
   and independent data collection/configuration.
2. Move oracle keys out of the project workspace; publish operator identity and
   rotation process; keep provenance records accurate.
3. Raise `min_oracles` to a meaningful threshold (for example 2 of 3 or 3 of 5)
   and test failure of one operator.
4. Publish the exact oracle software version, Horizon sources and evidence
   documents for every submission so third parties can recompute scores.
5. Commission an independent security/data review of both contract and backend
   pipelines.
6. For Mainnet, define slashing or removal governance for misbehavior; the
   contract currently only allows admin removal.

None of these steps has been completed, and this report does not claim
independence.

## 7. Reproduce

Local checks:

```bash
cd /workspaces/Onchain-Identity-Reputation
cargo test --workspace
cd sdk && npm run build && npm run lint && npm run test:coverage -- --runInBand
cd ../backend && npm test
```

Live Deployment 4 evidence was produced by
[`sdk/scripts/deployment4-lifecycle-evidence.mjs`](sdk/scripts/deployment4-lifecycle-evidence.mjs)
with temporary test keys. The script requires admin/issuer/oracleA/oracleB/
borrower/newowner secrets from environment variables and never stores them in
the repository. Output is committed (sanitized) as
[`docs/evidence/deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json).
