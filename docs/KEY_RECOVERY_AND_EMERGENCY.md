# Key Recovery & Emergency Governance Procedures

## 1. Governance Architecture
- **Multisig (`contracts/multisig`):** 2-of-3 (or M-of-N) signer threshold. Any single compromised key cannot propose+execute unilateral changes.
- **Timelock Controller (`contracts/timelock-controller`):** Enforces a mandatory `min_delay` before any scheduled administrative action (`add_issuer`, `remove_oracle`, `update_contract`, `upgrade`, `transfer_admin`) can execute.

## 2. Compromised Signer Key Recovery (1 of 3 Compromised)
1. Remaining **2 honest signers** propose and approve a `Multisig` governance action to deploy a replacement `Multisig` contract with the rotated signer set.
2. Through the existing `Multisig`, schedule a `TimelockController::transfer_admin(new_multisig)` operation.
3. Wait `min_delay`, then execute `TimelockController::execute(op_id)` with 2-of-3 approvals.
4. Verify `timelock.admin() == new_multisig` on-chain.

## 3. Malicious Timelock Proposal Cancellation
1. If a malicious proposal is scheduled during a key compromise or bug, any **2-of-3** honest signers propose and approve `Multisig::propose(timelock, "cancel", [op_id])`.
2. Execute `cancel(op_id)` **before** `ready_at` elapses.
3. Verify `timelock.get_operation(op_id).cancelled == true`.

## 4. Oracle Compromise / Score Manipulation Emergency
1. **Immediate Freeze:** Affected subject (or admin) calls `reputation-score::dispute_score(caller, subject)`. `score(subject)` immediately returns `0` and `submit_signals` rejects updates with `Error::Disputed`.
2. **Oracle Removal:** Multisig schedules `timelock.schedule(reputation_score, "remove_oracle", [rogue_oracle], salt, delay)` and executes after `min_delay`.
3. **Resolution:** After a replacement oracle attests or stale signals are cleared, admin calls `resolve_dispute(subject, clear_signals)`.

## 5. Persistent Storage TTL Maintenance
- Threshold: `100_800` ledgers (~5.8 days); Bump: `518_400` ledgers (~30 days).
- Run `backend/src/ttl-keeper.js` via cron (recommended every 7 days) to call `extend_token_ttl`, `extend_credential_ttl`, and `extend_signals_ttl` for active identities.
