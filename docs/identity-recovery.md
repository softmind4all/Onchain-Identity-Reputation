# Identity Recovery and Wallet Migration

Status: **implemented in source; not deployed.** The `soulbound-token`
contract now has a delayed recovery flow with tests. Deployment 2 still runs
the old bytecode, so the live site cannot use it. A redeploy and owner approval
are required before it is live.

## Recovery model (source, 2026-12-14)

A recovery moves one token from an old address to a new address:

1. `begin_recovery(old_owner, new_owner)` — the admin authorizes and the new
   owner also authorizes, which proves control of the destination. The contract
   checks that the old address holds a token, the new address does not, and no
   recovery is already pending. It records `requested_at` and `executable_at`.
2. The request is public. The old owner can call
   `cancel_recovery(old_owner, old_owner)` during the window if they still hold
   their key.
3. `complete_recovery(old_owner)` — admin only, and only after the delay. It
   removes the token from the old address and writes the same token data (URI
   and `issued_at`) to the new address, so the identity history moves with it.

Delay: 7 days by default. The admin can change it with `set_recovery_delay`,
but never below one hour.

SDK: `SoulboundTokenClient.beginRecovery`, `cancelRecovery`,
`completeRecovery`, `recovery` and `recoveryDelay`.

## Trust boundary

The admin still starts the recovery, so a compromised admin can move a token
after the delay. The delay plus the old owner's cancel right is the safety
window. This is not worse than the deployed contract, where the admin can
already revoke and re-mint; the difference is that the move is public, delayed
and cancellable, and keeps the original issue time.

A fully trustless recovery needs proof that the new address belongs to the same
person. That is not in the contract today. Do not describe recovery as
trustless until such a proof exists.

## Deployed behaviour (Deployment 2)

- A soulbound token is bound to one address at mint time.
- Only the contract admin can mint or revoke.
- `transfer` always panics, so a token never moves between addresses.
- Credentials are keyed by `(subject, credential_type)` and reputation by the
  subject address.

Consequence on the live deployment: if a user loses access to a wallet, the
identity and its credentials stay tied to the old address. The admin can revoke
and re-mint to a new address, but that is operator trust, not a protocol
recovery.

## Deploy checklist

1. Approve the ABI change.
2. Deploy the new `soulbound-token` wasm and initialize it.
3. Point the config at the new contract ID; update `TESTNET_DEPLOYMENT_EVIDENCE.md`.
4. Re-mint existing identities, or keep the old contract read-only and migrate.
5. Update the SDK and UI to call the new methods.
