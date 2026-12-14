# Soroban TTL Keeper and Recovery

All contracts bump instance and persistent TTL on access:

| Setting | Value | Effect at 5 s ledgers |
|---|---|---|
| `TTL_THRESHOLD` | 100 ledgers | Extend when fewer than ~8 minutes remain |
| `TTL_EXTEND_TO` | 100,000 ledgers | Extend to ~5.8 days |

The policy is compiled into the contracts and is not admin-tunable. An
automated keeper is implemented at `backend/src/ttl-keeper.js` with a CLI at
`backend/scripts/ttl-keeper.mjs` (`npm run keeper` from `backend/`). It is unit
tested and was live-rehearsed on Deployment 4 on 2026-12-14 (11/11 probes
SUCCESS; see §2.2 and `docs/evidence/deployment4-ttl-keeper-rehearsal.*`). It
is not yet scheduled and has not been run through an archival/restore drill.

**Correction (2026-12-14):** earlier versions of this document and the keeper
claimed that a read extends the entry. That is false. A Soroban RPC read is a
simulation and changes no ledger state, so the old keeper extended nothing. The
keeper now sends one signed transaction per probe through the SDK
`extendTtl` methods, and it fails fast when no signer is configured.

## 1. Why a keeper is needed

A credential, token, oracle submission, or per-subject count that nobody reads
or writes for ~5.8 days can archive. Archived entries do not disappear: they
must be restored before the contract can read them. Consequences:

- `CredentialRegistryClient.verify` / `get` fail with a restore-required error;
- `ReputationScoreClient.score` / `signals` can fail for that subject;
- `credential_count` does not bump every credential key it scans, so a subject
  with many credentials is more exposed.

The SDK deliberately fails loudly instead of returning `0` or `false`.

## 2. Keeper design (required before Mainnet)

A keeper is an off-chain job with a funded Stellar account. It must:

1. Enumerate the deployed contract IDs and the subjects/credentials that
   matter. There is no on-chain enumeration for all credential keys, so the
   keeper must maintain an index from events (`issued`, `revoked`, `minted`,
   `update`, `addoracle`) or from the backend database.
2. For each live contract and key, read the entry's `liveUntilLedger` from
   Soroban RPC (`getLedgerEntries`).
3. If `liveUntilLedger - currentLedger < THRESHOLD` (use 10,000 ledgers for
   operational margin), submit an `extendFootprintTtl` operation or a real
   transaction that calls a function which extends the entry's TTL. A read via
   simulation is not enough.
4. Alert on any entry that cannot be extended (insufficient balance, RPC
   error, missing footprint).
5. Run at least daily, and always after a long period of inactivity.

A correctness-first version should extend every known key regardless of the
remaining TTL; it is idempotent and cheaper to reason about than selective
extension.

### 2.1 Implementation

The keeper takes the correctness-first route: instead of reading
`liveUntilLedger` and deciding selectively, it sends one transaction for every
indexed key. The SDK exposes `extendTtl(signer, subject[, credentialType][, extendTo])`
on each client. Each call:

1. simulates the corresponding read (`score`, `credential_count`, `get`,
   `has`, `has_token`) to obtain the exact ledger keys it touches;
2. builds a transaction with `Operation.extendFootprintTtl({ extendTo })` whose
   read-only footprint is those keys (deduplicated, and the simulated read
   keys are used even if the entry is absent);
3. prepares, signs and submits the transaction, returning its hash.

On access contracts bump TTL only when remaining TTL is below
`TTL_THRESHOLD` (100 ledgers). `extendFootprintTtl` sets the entry lifetime to
at least `extendTo` ledgers from the current ledger, so it extends regardless
of the current remaining TTL and is idempotent. The source account pays one fee
per probe; fees scale with `extendTo` and footprint size, so keep it funded.

It does not build ledger keys or enumerate state. The operator supplies an
index derived from the backend database or contract events:

```json
{
  "subjects": ["G...", "G..."],
  "credentials": [{ "subject": "G...", "type": "kyc" }]
}
```

Indexed subjects are extended through every configured client: `score`,
`credentialCount`, `has` and `hasToken` (reputation, credential registry,
soulbound token, aggregator). Indexed credentials use `get`, which touches the
credential key that `credentialCount` does not. Duplicates are removed,
addresses are validated. Probes run **sequentially**: with a single signer,
concurrent submissions reuse the same account sequence (`tx_bad_seq`,
`TRY_AGAIN_LATER`, timeouts). There is no concurrency option.

Configuration:

| Variable | Required | Meaning |
|---|---|---|
| `TTL_KEEPER_INDEX` | yes | Path to the index JSON described above |
| `KEEPER_SECRET` (or `ORACLE_SECRET`) | yes | Funded source account keypair; pays one fee per probe |
| `SOULBOUND_CONTRACT`, `CREDENTIAL_CONTRACT`, `REPUTATION_CONTRACT`, `AGGREGATOR_CONTRACT` | at least one | Contracts to touch; unset contracts are skipped |
| `SOROBAN_RPC_URL` | no | Defaults to Testnet RPC |
| `NETWORK_PASSPHRASE` | no | Defaults to Testnet passphrase |
| `TTL_KEEPER_EXTEND_TO` | no | Minimum TTL in ledgers, positive integer, default `100000` (~5.8 days at 5 s ledgers) |

```bash
cd backend
TTL_KEEPER_INDEX=./ttl-index.json npm run keeper
```

Exit code 0 means every indexed entry was extended; 1 means at least one failed
(archived entry, insufficient funds, RPC error) and an operator must
investigate; 2 is a configuration error. The summary lists each transaction
hash so an operator can check the ledger. Schedule it at least daily and after
any long period of inactivity. The keeper does not restore archived entries —
that remains the manual procedure in §3.

### 2.2 Live rehearsal (Deployment 4, 2026-12-14)

Run against the four Deployment 4 contracts with 4 subjects, 1 credential type
and 11 probes, `TTL_KEEPER_EXTEND_TO=130000`. All 11 transactions were SUCCESS
(ledgers 6249313–6249323). Ledger-key snapshots taken before (ledger 6249311)
and after (6249326) show 21 keys queried, 15 existing entries extended, with
per-entry TTL deltas between +5,019 and +10,165 ledgers (the lower deltas were
entries already extended by a partial first run that failed under the old
concurrent submission mode). The first run with concurrency 4 failed 6/11
probes with sequence errors/timeouts, which is why probes are now sequential;
a unit test asserts peak in-flight probes is 1.

Evidence:
[`docs/evidence/deployment4-ttl-keeper-rehearsal.json`](evidence/deployment4-ttl-keeper-rehearsal.json)
and
[`docs/evidence/deployment4-ttl-keeper-rehearsal.txt`](evidence/deployment4-ttl-keeper-rehearsal.txt).
Restoration/archival recovery was not exercised.

## 3. Manual recovery

When a read reports that entries must be restored:

1. Identify the contract ID and the ledger keys from the RPC error or the
   backend audit log. Never guess keys on Mainnet.
2. Fund a source account with enough XLM for the restore fee.
3. Restore with the Stellar CLI:
   `stellar contract restore --network <network> --source <identity> --id <contract-id>`
   (add the specific ledger keys when restoring a subset).
4. Re-run the read through the SDK and confirm a real value, not a default.
5. Record the restore transaction hash in the deployment evidence.
6. Extend TTL for neighbouring entries before they archive as well.

## 4. Test coverage today

- Contract tests advance the ledger past `max_signal_age` and confirm stale
  submissions are ignored and recover on resubmission.
- Contract tests read state after long timestamp jumps.
- The keeper is unit tested (`backend/tests/ttl-keeper.test.js`): index
  validation and de-duplication, sequential execution (peak in-flight 1),
  `extendTo` forwarding, every configured probe, skipping unconfigured
  contracts, failure collection, the mandatory signer and empty-input errors.
  The tests assert that every probe calls an `extendTtl` method with the signer
  not a read method.
- The SDK `extendTtl` direct `extendFootprintTtl` path was exercised live in
  the Deployment 4 rehearsal in §2.2 (11/11 SUCCESS).
- There is no test that forces a real Soroban archival/restore cycle, and the
  manual restore procedure has not been rehearsed on Testnet.

## 5. Status

| Item | Status |
|---|---|
| On-access TTL bump | Implemented and tested |
| Restore-required error in SDK | Implemented |
| Manual restore procedure | Documented here; not rehearsed on Testnet |
| Automated keeper | Implemented (`backend/src/ttl-keeper.js`, unit tested, live-rehearsed on Deployment 4 11/11 SUCCESS); needs scheduling and an archival/restore drill before Mainnet |
| Longer TTL / admin-tunable policy | Not implemented; requires redeploy |
