# Incident Response Runbook

Scope: the oracle backend, the deployed Soroban contracts, and the issuance
frontend. This runbook assumes the backend is deployed with
`RATE_LIMIT_STORE=redis` and `IDEMPOTENCY_STORE=redis`.

No production on-call rotation exists yet. Until one does, a named maintainer
must own the alert receiver described below.

## 1. Alert sources

| Source | Signal | Meaning |
|---|---|---|
| `/metrics` | `oracle_submissions_total{result="failed"}` rising | On-chain submission or Horizon failures |
| Alert webhook | `oracle_submission_failed` (critical) | A submission returned 502 |
| Alert webhook | `api_key_not_configured` (critical) | Backend started without a required key |
| Alert webhook | `signal_pipeline_error` (warning) | Signal collection failed before submission |
| `/health` | `status`, `oracleSubmission`, `issuerManagement`, store backends | Configuration readiness |
| Soroban events | `dispute`, `resolved`, `addoracle`, `rmoracle`, `setadmin` | Governance or freeze changes |
| Horizon | Admin account thresholds/signers, balances | Unauthorized admin change or low balance |

The in-process alerter de-duplicates per type and severity for 60 seconds.
Configure `ALERT_WEBHOOK_URL` to a receiver that pages on `critical` and opens
a ticket on `warning`. Never include API keys, secrets, signed XDR, or personal
data in alert fields.

## 2. Severity and first response

| Severity | Example | First action |
|---|---|---|
| SEV-1 | Oracle secret suspected compromised; admin signer changed unexpectedly | Rotate keys, pause oracle submission, follow §3 |
| SEV-1 | Contract state archived and scores/credentials unreadable | Follow §6 restore procedure |
| SEV-2 | Submission failure rate above 10% for 15 minutes | Check Horizon/RPC, balance, key configuration; §4 |
| SEV-2 | Redis unavailable | Replicas fail closed on startup; restart after Redis recovers; §5 |
| SEV-3 | Single operator stale or quorum at risk | Contact operator; raise quorum monitoring; §7 |
| SEV-3 | Isolated dispute opened | Verify challenger evidence; admin resolves; §8 |

## 3. Key compromise

1. Stop the affected process or remove the backend's access to the key.
2. If the **oracle key** is compromised, the admin removes the oracle with
   `remove_oracle`. This deletes its submissions and provenance.
3. If the **API key** is compromised, set a new `ORACLE_API_KEY` /
   `ADMIN_API_KEY`, keep the old value in `*_PREVIOUS` only long enough to
   rotate clients, then unset it. The backend compares both in constant time.
4. If the **admin key** is compromised, execute the staged multisig migration
   only if the signer set is still trustworthy; otherwise treat all contract
   state as untrusted and stop issuance. Do not attempt an ad-hoc recovery on
   Testnet without a second reviewer.
5. Record what was rotated, when, and by whom. Do not paste secrets into
   tickets or chat.

## 4. Submission failures

1. `GET /health` — confirm `oracleSubmission` is true and the stores are the
   expected backends.
2. Check `oracle_submissions_total` by result and the audit log for
   `oracle.submission.failed`.
3. Verify `HORIZON_URL`, `SOROBAN_RPC_URL`, `NETWORK_PASSPHRASE` and the
   contract IDs.
4. Check the oracle account balance and sequence number on Horizon.
5. If the failure is a simulation error mentioning archived entries, go to §6.
6. Retry with the same `Idempotency-Key` only after the cause is understood; a
   5xx is deliberately not cached.

## 5. Redis / shared-store outage

Both Redis-backed stores fail fast at startup: a replica that cannot reach
Redis exits instead of silently falling back to per-instance state.

1. Restore Redis connectivity and confirm `PING`.
2. Restart replicas; `/health` must report `rateLimitStore: "redis"` and
   `idempotencyStore: "redis"`.
3. During the outage, idempotency and rate limits are not shared. Do not run
   mixed fleets (some replicas on memory, some on Redis); stop traffic to
   avoid double submission and unthrottled writes.
4. Redis holds only short-lived counters and idempotency results; no keys or
   personal data. Losing it is safe but may allow retries to re-execute.

## 6. Archived contract state

Soroban entries archive when their TTL expires. The contracts bump TTL on
access with a 100-ledger threshold and a 100,000-ledger extension
(~5.8 days at 5 s ledgers).

1. Reads via the SDK fail with an explicit restore-required error; they never
   return a false zero.
2. Restore the archived footprint with the Stellar CLI
   (`stellar contract restore` against the affected contract/ledger keys)
   using a funded source account.
3. Re-run the read. Then run the keeper procedure in
   [`ttl-keeper.md`](ttl-keeper.md) so the entry does not archive again.
4. Run the automated keeper (`cd backend && npm run keeper` with
   `TTL_KEEPER_INDEX` set) so neighbouring entries are touched too. It has unit
   tests but has not been exercised against a live network here; schedule it
   and verify the first production run manually.

## 7. Operator outage or quorum risk

1. Confirm `submission_count(subject)` and the last submission time for each
   oracle.
2. A single unavailable operator does not block the score if `min_oracles` is
   still met.
3. If fresh submissions fall below `min_oracles`, scores return 0 by design.
   Contact the operator; do not lower the quorum to restore a number.
4. If an operator is compromised, remove it and disclose the change. Removing
   an oracle deletes its stored submissions.

## 8. Dispute handling

1. A `challenge` event freezes the subject's score at 0 and blocks new
   submissions.
2. Collect the challenger's evidence off chain and ask the oracle operators for
   the underlying data.
3. The admin resolves with `resolve_dispute(subject, clear_signals)`:
   `false` restores the existing submissions, `true` deletes them.
4. Record the decision and rationale in the audit log or a public issue.

## 9. Recovery checklist

- [ ] Root cause identified, not just symptom.
- [ ] Secrets rotated if exposed; old `*_PREVIOUS` values removed.
- [ ] Stores healthy and `/health` reports the intended backends.
- [ ] Submission success rate and latency back to baseline for 30 minutes.
- [ ] Any dispute or oracle change reflected in monitoring.
- [ ] Post-incident note added without secrets or personal data.
