# Reputation Scoring Model

**Date:** 2026-12-07; backend v3 section updated 2026-12-11; ABI v4/deployment notes updated 2026-12-14.
**Scope:** the formula in `contracts/reputation-score`, the signal pipeline in
`backend/src/signals.js`, and the oracle/quorum design.

This document (a) verifies that the documented formula matches the code, (b)
records how gameable each signal is today, and (c) proposes a defensible model
that separates what is *implemented*, what is *tested*, and what is only a
*proposal*.

---

## 1. What the contract actually computes

`contracts/reputation-score/src/lib.rs`:

```text
W_TX_VOLUME   = 250   (25%)
W_CREDENTIALS = 300   (30%)
W_GOV_VOTES   = 150   (15%)
W_ACCOUNT_AGE = 150   (15%)
W_DEFI        = 150   (15%)
                  sum 1000

each submitted signal is clamped:  v = min(v, 100)
weighted = Σ (signal × weight)        (max 100 × 1000 = 100 000)
score    = min(weighted / 100, 1000)  (integer division, truncates)
```

Both boundaries hold: all-zero signals → 0; all-100 signals → 1000. There is no
overflow: the largest intermediate is `100 × 1000 = 100 000`, far below
`u32::MAX`. `cargo test` covers `0`, `1000`, the credential-only `300`, clamping
of `10 000` inputs, and the even/odd median cases.

### Resolving the documented ambiguity

The README and module doc use three different units. They are consistent once
read together:

- A **raw** metric (transactions, days, credentials) is normalized by the
  backend to a **0–100 signal**.
- The contract multiplies that signal by a **basis-point weight** (sum 1000) and
  divides by 100, producing the **0–1000 score**.

So "25%" is a weight, "0–100" is the normalized input, and "0–1000" is the
output. The one place the docs were ambiguous is that the contract's signal
parameter is itself called `tx_volume`; it is not a transaction count, it is
already the normalized 0–100 value. `sdk/src/types.ts` uses `SignalInput` to
make this explicit for integrators.

---

## 2. Quorum and median verification

`aggregate()` reads the current authorized oracle set, collects each oracle's
**latest** submission for the subject, and takes the per-signal median.

Verified by test:

| Property | Test |
|---|---|
| Each oracle stored independently | `duplicate_submission_replaces_and_counts_once` |
| Duplicate submit replaces, does not add a vote | same |
| Odd count → middle value | `quorum_uses_median_not_average_or_single_oracle` |
| Even count → mean of two middle values | `even_number_of_oracles_uses_mean_of_two_middle_values` |
| Below quorum → score 0 | `quorum_requires_minimum_submissions` |
| Removing an oracle deletes all its submissions | `removing_oracle_drops_every_submission_it_made` |
| Re-adding an oracle does not restore old data | `readding_an_oracle_does_not_restore_old_submissions` |
| Quorum raise/lower in both directions | `quorum_changes_control_when_a_score_exists` |
| Two colluding oracles cannot move a 5-oracle median | `two_colluding_oracles_cannot_move_a_five_oracle_median` |
| Outlier cannot drag a 3-oracle median | `quorum_uses_median_not_average_or_single_oracle` |

### Can two oracle addresses be controlled by one operator?

**Yes, and the live deployments demonstrate it.**
`TESTNET_DEPLOYMENT_EVIDENCE.md` records two project-run oracles on Deployment
3 (`GAPZJAW…F34` and `GDXFOO…EL`) and two on Deployment 4
(`GCXEPQ…DWL7` and `GCHI3B…Y56G`); an earlier v3 deployment used
`GB3OAG…MQINDY` and `GDOAP6DZ…WLLEK`. `require_auth` only proves control of a
key, not independent ownership. With `min_oracles = 2` and both addresses
under one operator, the "2-of-2 median" is a single-operator score with extra
steps.

The code cannot detect collusion. Decentralization is an **operational**
property: independent operators, independent key custody, and a published
provenance record are required before the word is justified.

---

## 3. How gameable was each signal before v3?

This section records the historical count-based model that shipped before
2026-12-11. Section 8 describes the implemented v3 controls; treat the table
below as the gap analysis that motivated them. The on-chain weights and clamp
are unchanged.

The pre-v3 backend (`backend/src/signals.js`) computed:

| Signal | Source | Cap | Cheap manipulation |
|---|---|---|---|
| `tx_volume` | `transactions.length` | 500 | Send 500 self-payments (dust + base fee). Reaches max for a few XLM. |
| `credential_count` | on-chain active count | 100 | Requires 100 distinct credential types from whitelisted issuers; costly but issuer-dependent. Credential spam is bounded by the issuer allow-list, not by the subject. |
| `governance_votes` | `manage_data` ops whose name starts `gov`/`vote` | 100 | **Trivial.** 100 `manage_data` ops with `gov:1` reach max. The proxy is not a governance index. |
| `account_age_days` | first transaction `created_at` | 730 | Cannot be backdated, but aged accounts can be bought/reused; sock-puppet accounts are cheap to age. |
| `defi_interactions` | `invoke_host_function`, offers, LP deposits | 200 | **Trivial.** A loop of cheap contract invocations reaches max. |

Score impact of the cheapest full max: `tx 250 + gov 150 + defi 150 = 550`
(55% of the score) for a self-dealing account with no credentials and no real
usage. Account age adds up to 150 over two years. That is the core problem: the
majority of the weight is purchased with self-generated activity.

`GET /signals/:address` exposes exactly these values, so an attacker can
measure progress toward the maximum in real time.

---

## 4. Proposed defensible model

The goal is not to make reputation ungameable — it is to make the **cost** of a
fake unit of reputation exceed its value, and to make the model explainable.

### 4.1 Principles

1. **Cost-weighted, not count-weighted.** Weight activity by the economic value
   moved or the fee paid, not by the number of operations. One 1 000 XLM
   payment should count more than 1 000 dust payments.
2. **Diminishing returns.** Use a saturating curve (for example
   `100 × (1 − e^(−x/k))`) so the first units of activity matter most and
   grinding returns almost nothing near the cap.
3. **Independent evidence required.** A signal only counts if it is attested by
   an actor with something at stake (a whitelisted issuer, a contract that
   holds value), not by the subject's own repeated calls.
4. **Decay.** Every submission carries `updated_at`; a score older than a
   policy window should be treated as stale rather than authoritative.
5. **Separate "proof of personhood" from "proof of activity".** A sybil can
   manufacture activity; it cannot manufacture a unique-human attestation
   without a real external check.
6. **Publish the score decomposition.** The subject and any verifier should see
   which factors contributed, so an unexplained number is never trusted.

### 4.2 A concrete candidate formula

Keep the 0–1000 output and the five-factor shape, but change what the inputs
mean:

| Factor | Weight | Input | Anti-gaming control |
|---|---|---|---|
| Credential trust | 300 | Σ issuer trust weight of **active, unexpired** credentials, saturating | Issuer allow-list; credential type allow-list; expiry required for high-trust types |
| Value-weighted activity | 250 | Saturating function of XLM value moved over a trailing window, excluding self-transfers | Self-transfer exclusion; value weighting; trailing window |
| Account age & continuity | 150 | Age since first tx × activity continuity, saturating at 2 years | Requires non-trivial activity in the window; cannot be bought cheaply |
| Governance participation | 150 | Votes recorded by a **canonical** governance source (contract event or allow-listed governance contract) | Remove the `manage_data` prefix heuristic |
| DeFi depth | 150 | Distinct allow-listed protocols with value at risk, saturating | Distinctness + value; cheap repeated invocations do not count |

Additional rules:

- **Freshness:** implemented in ABI v2+ (`set_max_signal_age` and `aggregate`
  checks); submissions older than the window are ignored and score returns 0
  below quorum.
- **Revocation propagation:** implemented in ABI v4 when the reputation
  contract is bound to the credential registry (`set_credential_registry`).
  `score()`/`signals()` call `credential_count` live and cap the credential
  signal, so revocation/expiry/suspension takes effect immediately without a
  new oracle submission. Unbound deployments keep the oracle-submitted signal
  until resubmission.
- **Dispute window and correction:** implemented in ABI v4 (`challenge`,
  `resolve_dispute`, `resolve_dispute_with_correction`); a dispute freezes the
  score to 0 and blocks submissions until admin resolution.
- **Per-oracle stake/provenance:** operator provenance metadata is implemented
  in ABI v3 (`set_oracle_provenance`); economic staking/slashing is **not
  implemented** and remains a proposal.

### 4.3 What stays out of the contract

Value-weighted activity needs Horizon data the contract cannot see. The backend
oracle must compute it and the contract can only clamp it. This means the
**oracle remains the trust boundary**; the model above reduces gaming surface,
it does not remove the oracle trust assumption.

---

## 5. Honest limitations

- The score is **not sybil-resistant** on its own. It measures activity and
  attestations, not unique humanity.
- The median resists a minority of bad oracles, not a majority. With one
  operator holding both live oracles, the median is not a control at all.
- Integer truncation biases low; a max score requires every signal at 100.
- Account age and credential count are the only factors not directly grindable
  by the subject, and both are proxy measures.
- Dispute freezing/correction and provenance exist in ABI v4/v3, but there is no operator staking/slashing and no proof that oracle operators are independent.
- Staleness exclusion is implemented (section 7); it treats old data as absent,
  which is not the same as economically decaying a score.
- The backend normalization caps (500 tx, 200 DeFi, 100 governance, 730 days)
  are product choices and can be tuned by whoever runs the oracle; they are not
  enshrined on chain.

---

## 6. Status

| Item | State |
|---|---|
| Weighted formula, clamping, [0,1000] bounds | Implemented and tested |
| Per-oracle storage, duplicate prevention, median (odd/even) | Implemented and tested |
| Quorum minimum, oracle removal cleanup | Implemented and tested |
| Independent oracle operation | **Not achieved**; both live oracles are project-run |
| Stale-signal expiry | **Implemented in ABI v2+ and deployed** (Deployment 3 v3, Deployment 4 v4); see section 7 |
| Score refresh after credential revocation | **Implemented in v4** via live credential-registry binding (`set_credential_registry`); not captured when unbound |
| Dispute window / corrections / provenance | **Implemented in v3/v4**; admin-trusted |
| Oracle economic staking / slashing | **Not implemented** |
| Canonical governance signal | **Not implemented** (heuristic proxy) |
| Cost-weighted activity | **Implemented in the backend (v3)**; see section 8 |
| Distinct-venue / distinct-key deduplication | **Implemented in the backend (v3)** |
| Self-transfer, failed-tx and duplicate exclusion | **Implemented in the backend (v3)** |
| Burst / duplicate-ratio penalties | **Implemented in the backend (v3)** |
| Age × activity continuity | **Implemented in the backend (v3)** |
| Score breakdown in the API | **Implemented in the backend (v3)** |

---

## 7. Scoring v2 freshness (stale-signal expiry)

The freshness half of the proposal is implemented in ABI v2 and carried into
v3/v4; Deployment 3 runs reputation v3 and Deployment 4 runs v4, both with
`max_signal_age` configured. The original v2 `version()` returned `2`; current
v4 source returns `4`. The rest of this section documents the v2 entry points
unchanged since then.

### Behaviour

- `max_signal_age` is an admin-set number of seconds. Default: **604800**
  (7 days). `0` disables expiry.
- A submission counts while `now <= updated_at + max_signal_age`. At exactly the
  boundary it still counts; one second later it does not.
- `aggregate()` skips stale submissions before computing the median, so
  `score()`, `signals()`, and `submission_count()` all operate on fresh data
  only. A stale oracle cannot hold the median up, even with a high value.
- If fewer than `min_oracles` fresh submissions remain, `score()` returns 0.
- Stale entries are not deleted; they are ignored, so a later re-submission by
  the same oracle replaces the record as before.
- `version()` returns the ABI version (`2` in the original v2 build; current v4 source returns `4`).

### New entry points

| Function | Auth | Purpose |
|---|---|---|
| `set_max_signal_age(seconds)` | admin | Set the freshness window; emits `setmaxage`. |
| `max_signal_age()` | none | Read the window in seconds. |
| `version()` | none | ABI version (`2` in v2; current source `4`). |

SDK: `ReputationScoreClient.version()`, `.maxSignalAge()`,
`.setMaxSignalAge(signer, seconds)`.

### Tests added

| Test | What it proves |
|---|---|
| `version_is_two_and_default_max_age_is_one_week` | ABI version and default window |
| `stale_submissions_expire_and_recover_on_resubmit` | Boundary freshness, zero score when stale, recovery |
| `median_ignores_stale_oracles_only` | A stale high oracle drops out of the median |
| `zero_max_signal_age_disables_expiry` | Explicit opt-out works |
| `unauthorized_max_signal_age_change_is_rejected` | Config is admin-only |

### What v2 did not yet do (later added in v3/v4)

v2 had no credential-registry reference, no dispute window and no operator
provenance. ABI v3 added provenance and disputes; ABI v4 added the live
cross-contract credential-registry cap, correction records and evidence
metadata. Economic value decay and staking/slashing remain out of scope.
Section 1's formula and clamp are unchanged in v4.

---

## 8. Backend scoring v3 (implemented 2026-12-11)

`backend/src/signals.js` now targets the cheap-grinding paths in section 3. The
contract ABI and weights are unchanged: the backend still submits five integers
in `[0, 100]`, so this is a backend release, **not** a redeploy.

### Normalization

Every metric maps through `f(x) = 100·x / (x + k)` instead of a linear cap:

| Signal | Input | `k` | Notes |
|---|---|---|---|
| `txVolume` | Non-self native payments (XLM) + fees paid | 250 XLM | Failed and duplicate-hash transactions dropped |
| `credentialCount` | Active on-chain credentials | 20 | Issuer-gated; unchanged source |
| `governanceVotes` | **Distinct** `gov`/`vote` data keys | 10 | Replaying one key counts once |
| `defiInteractions` | **Distinct** contract ids / offer venues / pools | 20 | A loop into one contract counts once |
| `accountAgeDays` | Age capped at 730 days | — | Linear, multiplied by `0.4 + 0.6·continuity` |

`continuity = min(1, distinct active months / 12)`, computed over the scored
(unique, successful) transactions. An aged but dormant account therefore keeps
at most 40% of the age component.

### Anti-wash controls

- Self-transfers (`from == to`, or subject → subject) are excluded and counted
  in `diagnostics.selfTransfersExcluded`.
- Duplicate transaction hashes are scored once; failed transactions are
  ignored.
- More than 50 transactions in one hour applies a `0.7` multiplier to the two
  activity components; a duplicate ratio above 25% applies `0.8`. Both are
  reported in `diagnostics.penalties`.

### Explainability

`GET /signals/:address` and `POST /signals/:address` return:

- `signals`: the five integers that are submitted on chain.
- `breakdown`: per signal `{ raw, unit, formula, score }`.
- `diagnostics`: scored/dropped counts, XLM totals, burst and duplicate data,
  the distinct DeFi and governance keys, and active months.

### What v3 does not fix

- The oracle is still the trust boundary: it computes the input and the
  contract can only clamp it. A malicious oracle can submit any `[0,100]`
  value, bounded by the median when a genuine quorum exists.
- Governance remains a `manage_data` heuristic; deduplication raises the cost
  but does not make it canonical.
- Credential count is still count-based; the issuer allow-list is the real
  control.
- Economic decay over time is not applied: v2 freshness expiry (section 7)
  treats stale data as absent rather than discounting it.
- Caps and curve constants are backend policy, not enshrined on chain, and can
  be changed by whoever operates the oracle.

### Tests

`backend/tests/signals.test.js` covers self-transfer exclusion, dust vs. value,
unique/failed transactions, burst penalties, distinct governance keys, distinct
DeFi venues, diminishing credential returns, age continuity, curve bounds, and
a 200-case randomized invariant test asserting integer signals in `[0, 100]`.
`backend/tests/app.test.js` asserts that only the five numeric signals are
signed into the submission and that the breakdown is returned.
