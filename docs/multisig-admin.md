# Multisig admin

Soroban contracts see the admin as a Stellar account address. Stellar enforces
multisig at the account layer, so the contracts do **not** need a custom admin
list: every privileged call does `admin.require_auth()`, and the network requires
the admin account's medium threshold signatures.

**Prepared status 2026-12-14:** the staged scripts and the timelock contract are
tested in source. The live admin is still one key with 0/0/0 thresholds. The
migration is not executed: it needs three signer public keys, a funded admin
identity and the owner's explicit approval.

## Recommended production setup: 2-of-3

Use three independent signer keys held by different people or systems. The admin
account keeps its address but disables the master key and requires 2 of 3 signers.

1. Create/fund the three signer accounts. Each needs XLM for fees.
2. Add each signer to the admin account:

```bash
stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network testnet \
  --signer "$SIGNER_1_PUBLIC_KEY" --signer-weight 1

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network testnet \
  --signer "$SIGNER_2_PUBLIC_KEY" --signer-weight 1

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network testnet \
  --signer "$SIGNER_3_PUBLIC_KEY" --signer-weight 1
```

3. Disable the master key and require 2 signatures:

```bash
stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network testnet \
  --master-weight 0 \
  --low-threshold 2 \
  --med-threshold 2 \
  --high-threshold 2
```

The fourth transaction is signed by the master key **before** it is disabled,
so it satisfies the current threshold. After it lands, any admin transaction
needs two of the three signers.

4. Verify on Horizon:

```bash
curl -s "https://horizon-testnet.stellar.org/accounts/$ADMIN_ADDRESS" \
  | jq '{thresholds, signers}'
```

The output must show `med_threshold: 2`, `master_weight: 0`, and three signers
with weight 1.

## Admin transactions after multisig

> To add a real on-chain delay to admin actions, deploy the timelock controller
> and follow [`timelock-controller.md`](./timelock-controller.md). The timelock's
> own admin is this 2-of-3 account, so scheduling still needs two signatures.
> The section below covers direct multisig transactions, which remain useful for
> the one-time handover and for emergencies.

The CLI accepts only one `--sign-with-key` per invocation, and `--build-only`
does not attach Soroban auth entries. Simulate in root mode first, then append
each signature and send. The multisig admin must be the transaction source so
its envelope signatures satisfy the auth entry.

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account "$ADMIN_ADDRESS" \
  --network testnet \
  --build-only \
  -- add_oracle --oracle "$ORACLE" > tx.xdr

stellar tx simulate \
  --source-account "$ADMIN_ADDRESS" \
  --network testnet --auth-mode root tx.xdr > tx.sim.xdr

stellar tx sign --network testnet --sign-with-key "$SIGNER_1" --auto-sign tx.sim.xdr > tx.1.xdr
stellar tx sign --network testnet --sign-with-key "$SIGNER_2" --auto-sign tx.1.xdr > tx.2.xdr
stellar tx send --network testnet tx.2.xdr
```

[`scripts/deploy-testnet.sh`](../scripts/deploy-testnet.sh) does this
automatically for deploy and initialize when `ADMIN_SIGNER_1` and
`ADMIN_SIGNER_2` are set.

All four contracts now expose `transfer_admin` in source, so admin control can
move to a new account or to the timelock controller without a redeploy. The
**live** deployments of soulbound, credential, and aggregator predate that
function and still hold the admin fixed at `initialize`; migrating those three
requires the redeploy described in [`timelock-controller.md`](./timelock-controller.md).
Account-level multisig applies to every contract because the network enforces
the admin account's threshold.

## Migrating the live Testnet admin (staged, time-locked)

The live contracts store the admin address at initialization and enforce it with
`admin.require_auth()`. That means migrating the admin is an **account-level**
operation: the contracts do not change, and every privileged call keeps using
the same admin address while the network starts requiring 2 of 3 signatures.

[`scripts/migrate-admin-to-multisig.sh`](../scripts/migrate-admin-to-multisig.sh)
does the migration in two stages with a waiting window between them, so the
change is announced and reviewable before it becomes irreversible:

1. `add-signers` adds `SIGNER_1`–`SIGNER_3` at weight 1 **and keeps the master
   key enabled**. The account is still single-key controlled; nothing breaks if
   the migration is abandoned here.
2. `finalize` runs only after `TIMELOCK_SECONDS` (default 86400) have elapsed.
   It disables the master key and sets low/medium/high thresholds to 2/2/2.
   From then on every admin transaction needs two of the three signers.

### Rotate the admin-address oracle before `finalize`

One live oracle is the current admin account. After `finalize`, every
transaction sourced from that account needs two of the three signatures. The
backend holds a single `ADMIN_SECRET`, so both of these stop working:

- oracle submissions from the admin address (the transaction envelope cannot
  meet the 2-of-3 threshold), and
- the backend's `/issuers` and `/oracles` admin endpoints.

With `min_oracles = 2`, losing the admin-address oracle leaves only one
submission, so **scores return 0**. Sequence the migration as:

1. `add-signers` (master key still active).
2. Add a new independent oracle address, verify it submits, then
   `remove_oracle` the admin address. This must happen before `finalize`, while
   single-key admin calls still work.
3. `finalize` after the timelock, then `verify`.
4. Move admin API writes to the multisig CLI flow. A single-key backend
   `ADMIN_SECRET` can no longer authorize them.

```bash
# Read-only preflight: tools, identity, balance, signer keys, timelock state.
# Missing values are reported, not fatal; hard requirements exit non-zero.
ADMIN_ADDRESS=G... ADMIN_IDENTITY=live-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
  ./scripts/migrate-admin-to-multisig.sh doctor

# Read-only: current thresholds, master weight, signers (ADMIN_ADDRESS only)
ADMIN_ADDRESS=G... ./scripts/migrate-admin-to-multisig.sh status

# Stage 1: grant the three signers, record the timelock start
ADMIN_ADDRESS=G... ADMIN_IDENTITY=live-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
TIMELOCK_SECONDS=86400 \
  ./scripts/migrate-admin-to-multisig.sh add-signers

# Stage 2: after the window, disable the master key and require 2 of 3
ADMIN_ADDRESS=G... ADMIN_IDENTITY=live-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
  ./scripts/migrate-admin-to-multisig.sh finalize

# Read-only: assert 2/2/2, master weight 0, three signers.
# SIGNER_* are optional; without them the check asserts the count of three.
ADMIN_ADDRESS=G... ./scripts/migrate-admin-to-multisig.sh verify
```

`doctor`, `status` and `verify` never read a secret. Only `add-signers` and
`finalize` need `ADMIN_IDENTITY`, a local identity holding the current master
key. The script reads public keys from the environment, prints only public data,
records the timelock window in the git-ignored `deployments/admin-multisig.state`,
and refuses to finalize early or while a signer is missing.

### What the timelock does and does not enforce

- **Enforced on chain:** the 2-of-3 threshold. After `finalize`, any privileged
  contract call needs two signers, because Stellar checks the admin account's
  medium threshold.
- **Enforced by this tooling:** the waiting window between `add-signers` and
  `finalize`, and the safety checks before each stage. If a signer loses or a
  step fails, the migration can be paused while the master key still works.
- **Not enforced on chain:** a delay on *future* admin calls. Stellar account
  multisig has no time delay by itself. A cryptographic delay requires a
  [timelock controller](./timelock-controller.md) that holds the admin role, so
  each admin call is queued, waits, and can be cancelled. That contract now
  exists in this repository; it is not deployed, and three live contracts must
  be redeployed before they can hand their admin to it.
- **Operational control for daily admin calls:** until the timelock handover is
  complete, schedule admin transactions with a public notice period and have
  the signer set refuse to sign before it. That is a policy control, not a
  cryptographic one; state it that way in incident reports.

### Live migration status

The live Testnet contracts are **not yet migrated**. The script and runbook are
ready, but applying them needs the current admin secret and the Stellar CLI,
neither of which is available to the documentation/dependency work. Treat the
migration as an operational task owned by the key holders:

```bash
# Before: one signer, master key controls the account
ADMIN_ADDRESS=... ./scripts/migrate-admin-to-multisig.sh status

# After: master weight 0, thresholds 2/2/2, three signers at weight 1
ADMIN_ADDRESS=... ./scripts/migrate-admin-to-multisig.sh verify
```

Record the two stage transaction hashes and the final Horizon signer set in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md) when it is
executed.

## Privileged-operation verification matrix

After any admin change, verify each privileged entry point still authorizes the
intended address. `require_auth` is checked against the stored admin (or the
oracle/issuer allow-list), so a successful unauthenticated call is a failure.

| Contract | Entry point | Required authorization |
|---|---|---|
| soulbound-token | `mint`, `revoke`, `transfer_admin` | admin |
| credential-registry | `add_issuer`, `remove_issuer`, `transfer_admin` | admin |
| credential-registry | `issue` | whitelisted issuer |
| credential-registry | `revoke` | original issuer or admin |
| reputation-score | `add_oracle`, `remove_oracle`, `set_min_oracles`, `transfer_admin` | admin |
| reputation-score | `submit_signals` | whitelisted oracle |
| identity-aggregator | `update_contract`, `transfer_admin` | admin |
| timelock-controller | `schedule`, `cancel`, `update_delay`, `transfer_admin` | timelock admin (2-of-3) |

Each contract has tests that reject the call with no authorization
(`mock_auths(&[])`). On Testnet, confirm the stored admin with the `admin()`
getter after handover; the live soulbound/credential/aggregator bytecode
does not expose `admin()` until it is redeployed.

### Rotate the oracle set when the admin key moves

One live oracle is the current admin account. Moving the admin to a multisig
account does **not** change the oracle set: the old single key would remain an
authorized oracle and could keep submitting signals. Add the new operator
address with `add_oracle`, verify its submissions, then `remove_oracle` the old
admin address. Do this as its own reviewed operation; removing an oracle also
drops all of its stored submissions.

## Operational rules

- Never store signer secrets in the repository or CI logs.
- Keep the three signers in separate failure domains.
- Fund the admin account for future fees; signer accounts pay their own fees.
- Losing one key is survivable. Losing two keys makes the admin unrecoverable.
- Test the recovery path on Testnet before Mainnet.

## Automation

[`scripts/setup-multisig-admin.sh`](../scripts/setup-multisig-admin.sh)
performs the four configuration transactions. It accepts public keys only and
never prints or stores secrets.

```bash
ADMIN_IDENTITY=audit-admin \
SIGNER_1=G... SIGNER_2=G... SIGNER_3=G... \
./scripts/setup-multisig-admin.sh
```

## Testnet verification

A throwaway 2-of-3 admin was configured on Testnet at
`GB5RBM45NQXJYACF53EGQVHRDS2WVLNRKYUGYM3ZYL7P2ZZW64RKMJEP`. Horizon reported
`low/med/high = 2/2/2`, master weight 0, and three signers at weight 1. A
transaction was then signed by two signers and accepted.

The full deploy+initialize script was run with that multisig admin as the source
for initialization; it deployed and initialized all four contracts successfully:

| Contract | Testnet ID |
|---|---|
| soulbound-token | `CCZJHWZP2T55NZATFRS5MKRIE7IRYGMWXOCXTQM3F74MUZK27KBVB2QP` |
| credential-registry | `CBAYYHYK557S2NK3KBM7RPVUZHYCKDRLH4M6BMQ6ZOVMNE4Y6E3BKHJR` |
| reputation-score | `CC4UHIIS6OFQVFWYT4FBGEIXT5L52RHXSSYCVSN2T4MXPLNAELTH7B7A` |
| identity-aggregator | `CA6DGVWRDBAI3ZD7PNNVG32FPBSE2W72JA4EVUVAZRADGDEAQXECOA4S` |

This is a separate verification stack. The primary evidence stack documented in
`testnet-deployment.md` still uses a single-key admin; migrating it to multisig
is the remaining operational step.

## Limitation

Soroban SDK 21.7.6 has no `__constructor`, so a contract deployment and its
`initialize` call cannot be one transaction. The deploy runbook submits them
back-to-back and stops on the first failure. The multisig admin is what removes
the initialization front-running window: an attacker cannot authorize
`initialize` without two admin signers.
