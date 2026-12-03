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

Pass both signer identities to any privileged command:

```bash
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source-account "$DEPLOYER" \
  --network testnet \
  --sign-with-key "$SIGNER_1" \
  --sign-with-key "$SIGNER_2" \
  -- add_oracle --oracle "$ORACLE"
```

The contract's `transfer_admin` functions let the admin rotate to a new
multisig account without redeploying.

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

## Limitation

Soroban SDK 21.7.6 has no `__constructor`, so a contract deployment and its
`initialize` call cannot be one transaction. The deploy runbook submits them
back-to-back and stops on the first failure. The multisig admin is what removes
the initialization front-running window: an attacker cannot authorize
`initialize` without two admin signers.
