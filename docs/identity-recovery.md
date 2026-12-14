# Identity Recovery and Wallet Migration

Status: **not implemented**. This document records why, what the current
behaviour is, and what a contract change would need to fix it.

**Status 2026-12-14:** still not implemented, and not attempted on the live
deployment. A correct fix needs new contract methods and a redeploy, so it is
outside the current Deployment 2 bytecode. Credential renewal and issuer
suspension have the same constraint. The design gap is documented here rather
than worked around with operator-trust transfers.

## Current behaviour

- A soulbound token is bound to one address at mint time.
- Only the contract admin can mint (`soulbound-token.mint`) or revoke
  (`soulbound-token.revoke`).
- `transfer` always panics, so a token can never move between addresses.
- Credentials are keyed by `(subject, credential_type)` and reputation is keyed
  by subject address.

Consequence: if a user loses access to a wallet, the identity and every
credential tied to that address are unreachable. The admin can revoke the old
token, but there is no contract-level proof that the same person now controls a
new address. Re-minting to a new address on request would transfer the identity
on operator trust alone.

## Why no workaround was shipped

A frontend-only "recovery" would mean the admin re-mints to whatever address the
requester names. That is an operator-trust transfer dressed as a protocol
feature. It would also let anyone who sees a public profile ask to take it over.
Shipping it would be worse than documenting the gap.

## Required contract change

A safe design needs on-chain evidence that the old and new addresses are
controlled by the same party. Two workable options:

1. **Signed rotation with a delay**
   - `propose_rotation(new_address)` called by the current token holder,
     storing the request with a ledger timestamp.
   - `execute_rotation()` after a dispute window, moving the token, subject
     credential keys and reputation subject, or pointing them at a new
     subject via an alias table.
   - Admin can cancel during the window (for example after a reported theft).

2. **Admin rotation with the subject's signature**
   - The old and new addresses both sign a rotation message.
   - The contract verifies both signatures, then moves the token.
   - Keeps the admin as a safety valve without giving it unilateral power.

Both need: a token move or alias mapping, a credential re-key path, and a
reputation subject migration. That is a new contract version and a redeploy —
out of scope for this phase because the deployed Testnet contracts are
preserved as deployed.

## What a user can do today

- Ask the admin to revoke the lost identity (this stops impersonation but does
  not restore access).
- Issue credentials again to the new address.
- Reputation signals are per address and are not transferable.

## What this means for verifiers

A public profile proves "this address held this identity at this time". It does
not prove that two addresses belong to the same person, and it cannot detect a
legitimate takeover attempt before it happens.
