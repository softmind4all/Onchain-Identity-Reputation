# Oracle Operator Model

This document defines how reputation oracles are supposed to be operated. It
separates **contract administration** from **data submission**, describes the
provenance record, and states the trust boundary that remains after ABI v3.

The code implements the mechanics described here. The current Testnet
deployment does **not** yet satisfy the independence requirements.

**Prepared status 2026-12-14:** two oracles are live, both project-run, and
`min_oracles` is 2. No independent operator has been onboarded. The onboarding
process is ready; see sections 2 and 5. Do not claim independence without
separate keys, real operational control and a public provenance record.

## 1. Roles

| Role | Key holder | Can do | Must not do |
|---|---|---|---|
| Contract admin | 2-of-3 multisig behind the timelock (staged, not live) | `add_oracle`, `remove_oracle`, `set_min_oracles`, `set_max_signal_age`, `set_dispute_window`, `set_oracle_provenance`, `resolve_dispute`, `transfer_admin` | Submit signals or issue credentials |
| Oracle operator | Independent organisation, one key per operator | `submit_signals` for its own address | Administer contracts, resolve its own dispute, or sign for another oracle |
| Challenger | Any Stellar account | `challenge` within the dispute window | Resolve a dispute or change scores directly |
| Issuer | Whitelisted credential issuer | `issue`, `revoke` its own credentials | Submit reputation signals |

The oracle address in a submission must equal the signing key: the contract
calls `oracle.require_auth()`. A compromised admin key can whitelist a
malicious oracle, which is why the admin must be a multisig plus timelock.

## 2. Independence requirements

An operator counts as independent only when all of the following hold:

1. A distinct legal or organisational entity controls the signing key.
2. The key is held in an HSM, hardware wallet, or an equivalent isolated
   signer; it is never co-located with another operator's key.
3. The operator derives signals from its own Horizon/RPC infrastructure, not
   from another operator's feed.
4. The operator publishes a stable provenance record (name, URL, contact,
   jurisdiction) and a key-rotation policy.
5. No single person can sign for two operators. Three keys controlled by one
   team are one operator with three addresses.

The contract cannot verify any of this. The admin's provenance attestation is a
claim, not proof. Reviewers should treat same-team keys as one oracle when
reasoning about quorum.

## 3. Registering an operator

1. The operator generates a Stellar keypair and publishes its public key.
2. The admin verifies the independence checklist above off chain.
3. The admin calls `add_oracle(oracle)`.
4. The admin calls `set_oracle_provenance(oracle, name, url)`. Both values must
   be non-empty; the URL should resolve to the operator's published policy.
5. The operator runs `submit_signals` from its own account.

`oracle_provenance` returns the record and `oracles` returns the full set, so a
reviewer can reconstruct the operator list from chain state.

Removing an oracle deletes its provenance and all of its stored submissions.
Re-adding the same address does **not** restore old submissions.

## 4. Quorum and failure modes

The aggregate is the per-signal median of the latest fresh submission from each
authorized oracle. A score exists only when at least `min_oracles` fresh
submissions are present.

- **One operator offline:** the remaining operators still produce a score if
  the configured quorum is met. `submission_count` exposes how many
  contributed.
- **Stale operator:** submissions older than `max_signal_age` (default 7 days)
  are ignored by `score`, `signals` and `submission_count`.
- **One malicious operator:** with three or more healthy operators the median
  ignores a single outlier for every signal.
- **Compromised majority:** a majority of authorized keys can move the median
  arbitrarily. No on-chain mechanism fixes this; independence, quorum size and
  operator monitoring are the controls.
- **Admin-oracle overlap:** if the admin address is also an oracle, the
  "independent" count is lower than the address count. The current Testnet
  deployment has this overlap.

## 5. Disputes

Any account may `challenge(subject)` while the newest submission is within
`dispute_window` (default 1 hour). While a dispute is open:

- `score` returns 0;
- `submit_signals` for that subject is rejected;
- other subjects are unaffected.

The admin either resolves with `clear_signals = false` (existing submissions
become authoritative again) or `clear_signals = true` (all submissions for the
subject are deleted). A dispute is a circuit breaker, not a finding of fraud.
Slashing and operator bonding are **not** implemented.

## 6. Operating checklist

- [ ] Three or more independent operators, each with a published provenance
      record and distinct custody.
- [ ] `min_oracles` set to a majority of the expected operator count (for
      example 2 of 3).
- [ ] Automated freshness monitoring: alert when an operator has no submission
      for a subject or when `submission_count` falls below quorum.
- [ ] Alert on every `dispute`, `resolved`, `addoracle` and `rmoracle` event.
- [ ] Admin key is a 2-of-3 multisig, and the timelock controls admin calls.
- [ ] Documented off-chain process for resolving a dispute and, if needed,
      removing an operator.
