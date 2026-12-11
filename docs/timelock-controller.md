# Timelock controller

[`contracts/timelock-controller`](../contracts/timelock-controller) is a Soroban
contract that queues calls to other contracts and releases them only after a
fixed on-chain delay. It is designed to become the **admin** of the identity
contracts, so every future admin action is announced, reviewable, and
cancellable before it takes effect.

## Status

The contract is implemented and tested (14 unit tests, including a real
cross-contract test that proves a contract address satisfies the target's
`admin.require_auth()` through the invocation stack).

It is **not deployed** and no live contract has been handed over. Applying this
runbook needs the admin keys and the Stellar CLI, neither of which is available
to the repository work that produced this document. Treat every command below as
an operational task owned by the key holders.

## Why a contract, not just account multisig

Stellar account multisig gives you **2-of-3 signatures but no delay**. A
compromised pair of signers can act instantly. The timelock adds the missing
delay:

- The timelock's own admin is the 2-of-3 account, so scheduling needs two
  signatures.
- `schedule` records `eta = now + delay`; `execute` refuses before `eta`.
- `execute` is permissionless, so liveness does not depend on the signers
  staying online after scheduling.
- Anyone can watch `scheduled` events and react during the delay; the admin can
  `cancel`, and so can the signer set by refusing to execute.
- A queued operation expires 14 days after `eta`, so a forgotten operation
  cannot land unexpectedly much later.

Soroban authorizes a contract address when that contract is the direct invoker
of a call (`maybe_check_invoker_contract_auth` in `soroban-env-host`). The
timelock executes `target.function(args)` itself, so the target sees the
timelock as its admin and the network accepts the authorization. This is
verified end-to-end in
`contracts/timelock-controller/src/lib.rs` (`execute_after_eta_calls_target_as_admin`,
which runs with no mocked auth at execution time).

## Interface

| Function | Auth | Purpose |
|---|---|---|
| `initialize(admin, delay_seconds)` | admin | One-time setup. Delay must be `>= 3600`. |
| `admin()` / `delay()` / `operation_count()` | none | Configuration reads. |
| `schedule(target, function, args)` | admin | Queue one call; returns the operation id. |
| `execute(op_id)` | none | Run a queued call after `eta`; permissionless. |
| `cancel(op_id)` | admin | Cancel before execution. |
| `operation(op_id)` / `is_ready(op_id)` | none | Inspect queued work. |
| `update_delay(new_delay_seconds)` | admin | Delay for *future* operations only. |
| `transfer_admin(new_admin)` | admin | Rotate the scheduling admin. |

### What it enforces, and what it does not

- **Enforced on chain:** the delay, the expiry window, the admin-only schedule
  and cancel, and the target's admin authorization for the timelock address.
- **Enforced by the 2-of-3 account:** who may schedule or cancel.
- **Not enforced:** that the scheduled operation is *desirable*. The timelock
  makes actions observable and reversible within the window; it does not review
  them. Signers must still read `scheduled` events.
- **Not enforceable at handover:** the initial `transfer_admin` that makes the
  timelock the admin is signed by the outgoing admin and is not delayed. That is
  inherent: only the current admin can give up control. Keep that transaction
  in the migration record.

## Important constraint: a contract cannot be the *initial* admin

`initialize(admin)` calls `admin.require_auth()`. A contract address cannot
produce a transaction signature, and it is not in the invocation stack during
that call, so `initialize(timelock)` always fails with an auth error.

The correct sequence is therefore:

```text
deploy target
  → initialize(admin = 2-of-3 account)     (multisig signs)
  → transfer_admin(timelock_id)            (current admin signs; one-time handover)
  → all later admin calls go through the timelock
```

`transfer_admin` exists on all four contracts now, including the three that
previously had no way to change admin.

## Deploying the timelock

```bash
# Read-only preflight: tools, admin thresholds, signer identities, balances,
# timelock state and contract-id file. No secret is read.
ADMIN_ADDRESS=G... ADMIN_SIGNER_1=signer-a ADMIN_SIGNER_2=signer-b \
  ./scripts/migrate-to-timelock.sh doctor

ADMIN_ADDRESS=G...            # the existing 2-of-3 admin account
ADMIN_SIGNER_1=signer-a       # local identity names, not secrets
ADMIN_SIGNER_2=signer-b
DELAY_SECONDS=86400           # 24 hours
./scripts/migrate-to-timelock.sh deploy
```

The script builds all contracts, deploys `timelock_controller.wasm`, initializes
it, and records the id in the git-ignored `deployments/timelock.ids`. Then:

```bash
ADMIN_ADDRESS=G... ./scripts/migrate-to-timelock.sh status
```

`status` and `verify` need only `ADMIN_ADDRESS` (plus a `READER` identity for
`verify`); they never read a signer secret. `status` reads the timelock
admin/delay and each contract's `admin()` getter when the CLI and `READER` are
available, and says so when state reads are skipped.
Existing deployments of `credential-registry` and `identity-aggregator` do not
expose `admin()` yet, so they show `?` until redeployed.

## Migration path A — in place (`reputation-score`)

The live `reputation-score` already has `transfer_admin`, so its oracles, quorum
and submitted signals are preserved. No redeploy, no state export.

Preconditions:

1. The 2-of-3 migration in [`multisig-admin.md`](./multisig-admin.md) is complete
   and `verify` passes.
2. The timelock is deployed and `status` shows the expected admin and delay.

Then hand over the admin:

```bash
ADMIN_ADDRESS=G... ADMIN_SIGNER_1=... ADMIN_SIGNER_2=... \
TIMELOCK_ID=C... \
  ./scripts/migrate-to-timelock.sh handover <reputation-score-id>
```

`handover` calls `transfer_admin(timelock_id)` directly, signed by the current
multisig admin. It is deliberately *not* scheduled: the timelock is not the
admin yet, so it cannot authorize the call. Record the transaction hash.

Verify:

```bash
ADMIN_ADDRESS=G... ADMIN_SIGNER_1=... \
  ./scripts/migrate-to-timelock.sh status
```

`reputation-score` must show `admin=<timelock id>`.

### Changing admin configuration after handover

Every admin call is now a scheduled operation. For example, adding an oracle:

```bash
# 1. Schedule (2-of-3 signs). `args` is the JSON array of the inner call's
#    Soroban arguments, in the contract-spec representation.
./scripts/migrate-to-timelock.sh schedule \
  --target <reputation-score-id> \
  --function add_oracle \
  --args '["G..."]'

# 2. Read the operation id (schedule returns one in the transaction result;
#    operation_count is also the next id).
./scripts/migrate-to-timelock.sh status

# 3. After the delay, anyone can execute.
./scripts/migrate-to-timelock.sh execute --op-id 0
```

The timelock's `args` parameter is `Vec<Val>`. Build it with a client that can
encode contract values (the Stellar JS SDK's `nativeToScVal`, or the CLI's
contract-spec JSON form) and pass the resulting JSON array through unchanged.
The script does not reinterpret it.

## Migration path B — redeploy (`soulbound-token`, `credential-registry`, `identity-aggregator`)

### Why redeploy is required

The **deployed** wasm for these three contracts has no `transfer_admin`: the
admin is fixed at `initialize`. Their live admin cannot be changed without
replacing the contract. (The source now includes `transfer_admin`, but deployed
bytecode does not change.) `reputation-score` is the only live contract that can
be migrated in place.

Redeploying also fixes this permanently: after the redeploy, future admin
rotation is a `transfer_admin` call, no redeploy.

### Preconditions

- Path A is done and the timelock is live.
- `deployments/testnet.ids` has been backed up with the current contract ids.
- A freeze window is agreed: during migration, **writes to soulbound tokens and
  credentials must stop**, or state written to the old contracts after the
  export will be lost.

### What state exists, and where

| Contract | Storage | Public reads | Events that enumerate it |
|---|---|---|---|
| soulbound-token | `Token(address) → {uri, issued_at}` | `has(addr)`, `get(addr)` | `mint` (recipient only), `revoke` (owner) |
| credential-registry | `Credential(subject, type) → {issuer, subject, type, content_hash, issued_at, expires_at}`, `SubjectTypes(subject) → [type]` | `verify`, `has`, `get`, `credential_count` | `issue` (subject, type, issuer), `revoke` (subject, type) |
| identity-aggregator | admin + three sibling addresses | `profile`, `has_token` | none (configuration only) |
| reputation-score | oracles, quorum, per-oracle signals | `score`, `signals`, `oracles`, `min_oracles` | `update` (subject, oracle, score) |

Two consequences:

- Events enumerate **addresses and credential keys**, not full records. The
  export must follow discovery with per-item reads (`get`), because the `mint`
  event does not carry the URI and the `issue` event does not carry the hash or
  expiry.
- Per-oracle reputation submissions are not exposed, so they cannot be exported.
  This is why reputation is migrated in place. If reputation ever has to be
  redeployed, oracles must resubmit their signals.

### Step 1 — export (read-only)

Use Soroban RPC `getEvents` for the old contract ids and keep the raw JSON. For
each contract, filter on the event topics above and then simulate the reads for
every discovered key:

```bash
# Discover minted owners from the old soulbound contract.
curl -s "$RPC_URL" -H 'Content-Type: application/json' -d '{
  "jsonrpc":"2.0","id":1,"method":"getEvents","params":{
    "startLedger":<first-ledger>,
    "filters":[{"type":"contract","contractIds":["<old-soulbound-id>"],
                "topics":[["AAAADwAAAAVtaW50"]]
    }],
    "pagination":{"limit":10000}
  }}' > soulbound-events.json

# For every owner, read the token so the URI is preserved.
for owner in $(jq -r '.result.events[].value.xdr | @base64d' soulbound-events.json); do
  stellar contract invoke --id <old-soulbound-id> --source-account "$READER" \
    --network testnet --send=no -- get --owner "$owner"
done
```

A revoked token has no `get` result and must be skipped. The same pattern works
for credentials (`get --subject ... --credential_type ...`) and for the issuer
set (`addissuer`/`rmissuer` events). Store the export outside the repository and
checksum it before the freeze ends.

Enumerate the old admin, oracle set, and quorum with the read calls in the
table; those are small configuration values you can transcribe.

### Step 2 — deploy and initialize the new instances

Deploy the new wasm, initialize with the **2-of-3 account**, then hand each one
to the timelock exactly as in path A:

```bash
# For each of soulbound-token, credential-registry:
#   deploy -> initialize(admin = 2-of-3) -> transfer_admin(timelock)

# Aggregator: initialize with the NEW sibling ids, then hand over.
stellar contract invoke --id <new-aggregator-id> --source-account "$ADMIN_ADDRESS" \
  --network testnet -- initialize \
  --admin "$ADMIN_ADDRESS" \
  --soulbound_contract <new-soulbound-id> \
  --credential_contract <new-credential-id> \
  --reputation_contract <existing-reputation-id>

./scripts/migrate-to-timelock.sh handover <new-aggregator-id>
```

Do **not** repoint consumers at the new contracts yet.

### Step 3 — replay state

Replay is ordered so policy comes before data:

1. **Reputation:** no action (same contract).
2. **Soulbound tokens:** schedule one `mint(recipient, uri)` per exported token
   through the timelock. This is admin-only, so the multisig can do it without
   holder keys. `issued_at` becomes the replay time; the URI is preserved.
   Historical `issued_at` cannot be preserved without a migration entry point,
   which is intentionally not part of the permanent ABI.
3. **Credential issuers:** schedule `add_issuer(issuer)` for each issuer that
   was whitelisted at the freeze point.
4. **Credentials:** each credential must be re-issued by its **original issuer**
   (`issue` requires the issuer's signature), with the same type, content hash,
   and expiry. `issued_at` becomes the re-issue time. Coordinate this with the
   issuer set *before* the freeze; a credential whose issuer is unavailable
   cannot be restored by the admin.

For a large token set, schedule in batches and execute as each operation's delay
elapses; the timelock has no batch entry point by design (one reviewable call per
operation).

### Step 4 — verify the new state

Before cutover, compare old and new end-states, not just counts:

- every exported soulbound owner: `has(owner) == true` and `get(owner).uri` equal
  to the export;
- every active credential: `verify(subject, type) == true`, and `get` matches
  issuer, hash, and expiry;
- `credential_count(subject)` equal to the old value;
- `reputation.score(subject)` unchanged (same contract);
- `oracles()` and `min_oracles()` unchanged;
- each new contract's `admin()` equals the timelock id;
- the new aggregator's `profile(subject)` matches the old aggregator's for a
  sample of subjects.

### Step 5 — cutover

1. Update `deployments/testnet.ids` (or your environment config) to the new ids.
2. Point the SDK/app/backend configuration at the new aggregator and siblings.
3. Deploy/restart consumers, then unfreeze writes.
4. Run the app's read paths against the new deployment.
5. Keep the old contracts deployed and untouched. Do not revoke or delete
   anything from them during the soak period.

### Rollback

Cutover is a **configuration change**, not a destructive one, so rollback is
fast:

- Before the freeze ends: point consumers back at the old ids and resume writes;
  the old contracts are untouched.
- After writes resume on the new contracts: rolling back loses the writes made
  after cutover. Decide the soak window in advance and treat it as one-way after
  that point.
- The old contracts' admin is still the 2-of-3 account (never transferred), so
  the old deployment remains operable during the soak.

Do not hand the old contracts' admin to the timelock during migration: keeping
it on the multisig is what makes rollback and emergency revocation possible.

## Record keeping

For each stage record, in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md):

- timelock deploy and `initialize` transaction hashes;
- each `transfer_admin` (handover) hash;
- the export checksum and the ledger range it covers;
- every scheduled operation id with its target/function and `execute` hash;
- the final `verify` output.

## Current limitations

- The runbook and script are untested end-to-end against a live network in this
  environment (no Stellar CLI, no admin keys, no funded account).
- `status`/`verify` need a deployed timelock and the new contracts to report
  `admin`; the live bytecode of three contracts predates `admin()`.
- The script reads state with `--send=no`; if your CLI version predates that
  flag, use the equivalent view/simulate mode.
- Argument encoding for `schedule` is delegated to the caller's client; the
  script passes the JSON through unchanged.
