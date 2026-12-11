# Soroban TTL Keeper and Recovery

All contracts bump instance and persistent TTL on access:

| Setting | Value | Effect at 5 s ledgers |
|---|---|---|
| `TTL_THRESHOLD` | 100 ledgers | Extend when fewer than ~8 minutes remain |
| `TTL_EXTEND_TO` | 100,000 ledgers | Extend to ~5.8 days |

The policy is compiled into the contracts and is not admin-tunable. There is
**no automated keeper in this repository**; this document defines the required
procedure and the minimum acceptable implementation.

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
   operational margin), submit an `extendFootprintTtl` operation or a
   harmless read/write through the contract.
4. Alert on any entry that cannot be extended (insufficient balance, RPC
   error, missing footprint).
5. Run at least daily, and always after a long period of inactivity.

A correctness-first version should extend every known key regardless of the
remaining TTL; it is idempotent and cheaper to reason about than selective
extension.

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
- There is no test that forces a real Soroban archival/restore cycle; that
  requires a network and `stellar` CLI, neither available in this environment.

## 5. Status

| Item | Status |
|---|---|
| On-access TTL bump | Implemented and tested |
| Restore-required error in SDK | Implemented |
| Manual restore procedure | Documented here; not rehearsed on Testnet |
| Automated keeper | **Not implemented** — Mainnet blocker |
| Longer TTL / admin-tunable policy | Not implemented; requires redeploy |
