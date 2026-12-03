# Multisig admin

Soroban contracts see the admin as a Stellar account address. Stellar enforces
multisig at the account layer, so the contracts do **not** need a custom admin
list: every privileged call does `admin.require_auth()`, and the network requires
the admin account's medium threshold signatures.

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

The reputation contract exposes `transfer_admin` for rotating to a new account
without redeploying. The soulbound, credential, and aggregator contracts retain
the admin set at initialization; account-level multisig still applies to all of
them because the network enforces the account threshold.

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
