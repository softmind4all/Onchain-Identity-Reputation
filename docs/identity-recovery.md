# Identity Recovery and Wallet Migration

Status: **implemented and deployed on Deployment 3 and Deployment 4.**
Deployment 3 (live hosted services) runs the current source with recovery,
credential renewal and issuer suspension; Deployment 4 is a fresh single-admin
validation deployment used for the live lifecycle drill. See
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md) and
[`IDENTITY_LIFECYCLE_EVIDENCE.md`](../IDENTITY_LIFECYCLE_EVIDENCE.md).

**Dual-authorization support:** the contract requires both admin and new-owner
authorization on `begin_recovery`. The SDK supports this directly: pass a
`newOwnerSigner` as the fourth argument to `beginRecovery` (the SDK signs the
new owner's Soroban auth entry through `Signer.signAuthEntry`), or use the
three-step handoff (`prepareBeginRecovery` → `signBeginRecoveryAuth` →
`submitBeginRecovery`) when the new owner signs in a different wallet/session.
The main app uses the handoff with `FreighterSigner.signAuthEntry` and shows
prepare/sign/submit controls. This was exercised with real Deployment 4
transactions (both all-in-one and handoff flows) and cancelled afterward; see
[`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](evidence/deployment4-sdk-dual-auth-recovery.json).
The real Freighter extension was not automated for this UI flow in this pass.
On Deployment 3 the contract admin is the timelock contract, so admin
authorization for recovery must be scheduled through the timelock rather than
signed directly by an admin wallet.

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

SDK: `SoulboundTokenClient.beginRecovery(adminSigner, oldOwner, newOwner,
newOwnerSigner?)`, `prepareBeginRecovery`, `signBeginRecoveryAuth`,
`submitBeginRecovery`, `cancelRecovery`, `completeRecovery`, `recovery` and
`recoveryDelay`. Calling `beginRecovery` without `newOwnerSigner` when the admin
is not the new owner throws before submission. Testnet evidence: begin request 1
`51637994…` (ledger 6248252), cancel `7835089c…` (6248256), begin request 2
`3af27a16…` (6248258), and completion tx `2f6536da…` (SUCCESS, ledger
6248983) recorded in
[`docs/evidence/deployment4-recovery-evidence.json`](evidence/deployment4-recovery-evidence.json).
SDK dual-auth rehearsal (all-in-one begin `e3c7fec8…`, cancel `ee09c648…`;
handoff begin `26e92658…`, cancel `16180188…`) is recorded in
[`docs/evidence/deployment4-sdk-dual-auth-recovery.json`](evidence/deployment4-sdk-dual-auth-recovery.json).

## Trust boundary

The admin still starts the recovery, so a compromised admin can move a token
after the delay. The delay plus the old owner's cancel right is the safety
window. This is not worse than the deployed contract, where the admin can
already revoke and re-mint; the difference is that the move is public, delayed
and cancellable, and keeps the original issue time.

A fully trustless recovery needs proof that the new address belongs to the same
person. That is not in the contract today. Do not describe recovery as
trustless until such a proof exists.

## Earlier deployed behaviour (Deployment 2, superseded by Deployment 3)

- A soulbound token is bound to one address at mint time.
- Only the contract admin can mint or revoke.
- `transfer` always panics, so a token never moves between addresses.
- Credentials are keyed by `(subject, credential_type)` and reputation by the
  subject address.

Consequence on Deployment 2 (historical): if a user lost access to a wallet, the
identity and its credentials stayed tied to the old address. Deployment 3 now
runs the recovery flow. Recovery is still admin-initiated (not trustless); the
delay and old-owner cancel right are the safety window.

## Deploy checklist

1. Approve the ABI change.
2. Deploy the new `soulbound-token` wasm and initialize it.
3. Point the config at the new contract ID; update `TESTNET_DEPLOYMENT_EVIDENCE.md`.
4. Re-mint existing identities, or keep the old contract read-only and migrate.
5. Update the SDK and UI to call the new methods.
