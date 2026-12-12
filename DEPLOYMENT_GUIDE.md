# Deployment Guide

One page for taking this repository from clone to a public Testnet deployment.
Detailed documents are linked at the end.

## Prerequisites

- Node.js 20.9 or newer (22 or 24 recommended)
- A Vercel account (frontend)
- A host account for the backend (Render prepared) if you want the `/v1` API
- A Stellar Testnet wallet with Freighter for manual wallet checks
- No new contract deployment: the Testnet contracts already exist

## 1. Local verification

```bash
make install                  # sdk, backend, app
cd sdk && npm run build && npm test && cd ..
cd backend && npm test && cd ..
cd app && npm test && cd ..
```

Then a production build with the public contract IDs:

```bash
cd app
NEXT_PUBLIC_STELLAR_NETWORK=testnet \
NEXT_PUBLIC_NETWORK_PASSPHRASE="Test SDF Network ; September 2015" \
NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org \
NEXT_PUBLIC_SOULBOUND_CONTRACT=CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY \
NEXT_PUBLIC_CREDENTIAL_CONTRACT=CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V \
NEXT_PUBLIC_REPUTATION_CONTRACT=CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2 \
NEXT_PUBLIC_AGGREGATOR_CONTRACT=CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE \
npm run build
```

## 2. Confirm the chain state

```bash
./scripts/verify-testnet-evidence.sh        # contracts match recorded hashes
cd sdk && node scripts/verify-testnet-reads.mjs   # live read calls
```

## 3. Deploy the frontend

Follow `VERCEL_DEPLOYMENT.md`. Root Directory `app`, outside-root files
enabled, custom install command, eight public variables.

## 4. Deploy the backend (optional for the public demo)

Follow `BACKEND_DEPLOYMENT.md`. Start with `ORACLE_SECRET` and `ADMIN_SECRET`
unset and `RATE_LIMIT_STORE=redis`: you get a read-only, multi-instance-safe
API without any signing key on the host.

## 5. Verify the deployment

Follow `LIVE_TESTNET_VERIFICATION.md`. Record the URL, the date and the
observed results in that file. Do not mark a check as passed without an
observed result.

## 6. Operate and recover

- `PRODUCTION_OPERATIONS.md`: traffic, keys, logs, alerts, the keeper job.
- `ROLLBACK_GUIDE.md`: Vercel rollback, backend rollback, contract rollback
  policy.

## Documents

| File | Purpose |
|---|---|
| `DEPLOYMENT_ARCHITECTURE.md` | Components, hosts, trust boundaries |
| `DEPLOYMENT_READINESS_REPORT.md` | Audit findings, checks, blockers |
| `ENVIRONMENT_VARIABLES_REFERENCE.md` | Every variable and its scope |
| `VERCEL_DEPLOYMENT.md` | Vercel settings and steps |
| `BACKEND_DEPLOYMENT.md` | Image, Render Blueprint, production rules |
| `PRODUCTION_OPERATIONS.md` | Running the system |
| `ROLLBACK_GUIDE.md` | Reverting a bad deploy |
| `LIVE_TESTNET_VERIFICATION.md` | Evidence record for the public deployment |
| `TESTNET_DEPLOYMENT_EVIDENCE.md` | Canonical contract IDs, hashes, transactions |
