# Rollback Guide

## Frontend (Vercel)

Every deployment is immutable and keeps its own URL.

1. Project → Deployments.
2. Find the last known-good deployment.
3. Use "Promote to Production" (instant alias switch), or redeploy its commit.

If a bad commit merged into the production branch, revert it:

```bash
git revert <bad-commit>
git push origin main
```

Vercel rebuilds `main` automatically.

Environment variable mistakes are not fixed by a rollback: correct the value,
then redeploy. Changing a `NEXT_PUBLIC_*` value requires a new build, because
those values are inlined at build time.

## Backend (Docker host)

- Render: Deploys → select the previous live deploy → "Rollback".
- Any Docker host: redeploy the previous image tag. Tag images at build time,
  for example `onchain-identity-oracle:2026-12-12`.

A rollback of the backend does not touch chain state. Nothing the API writes
is stored locally; Redis holds only short-lived rate-limit and idempotency
keys.

If Redis is down, the service exits at startup by design. Restore the store
or temporarily set `RATE_LIMIT_STORE=memory` and `IDEMPOTENCY_STORE=memory`
**only** while running a single instance.

## Contracts

The Testnet contracts are preserved as deployed. This project does not
support an in-place code rollback of a Soroban contract: bytecode is
immutable, and `transfer_admin` is the only administrative escape.

If a contract must be replaced:

1. Build the WASM reproducibly (`./scripts/build-wasm.sh`).
2. Deploy a new contract ID; never overwrite the old one.
3. Update `TESTNET_DEPLOYMENT_EVIDENCE.md` and the `NEXT_PUBLIC_*` variables.
4. Rotate the aggregator reference to the new contract.
5. Redeploy the frontend so the new IDs are inlined.

Do not point the aggregator back at a superseded contract without checking
the quorum and signal format it expects.

## Data

There is no database to restore. The only local state is Redis: rate-limit
windows and idempotency keys. Losing it delays no user operation beyond one
idempotency window.

## Rollback checklist

- [ ] Record the failing deployment id and the change it contained.
- [ ] Switch to the last known-good frontend deployment.
- [ ] Roll back the backend image if it changed.
- [ ] Confirm `/health` returns `status: ok`.
- [ ] Load the site, check the CSP header, and read a profile.
- [ ] Note the incident in `LIVE_TESTNET_VERIFICATION.md` if user-visible.
