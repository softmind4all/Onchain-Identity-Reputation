# Vercel Deployment

Status: project configuration prepared and reproduced locally. No Vercel
project exists yet, so there is no public URL in this file.

## Project settings

| Setting | Value |
|---|---|
| Repository | `softmind4all/Onchain-Identity-Reputation` |
| Framework preset | Next.js |
| Root Directory | `app` |
| Include source files outside the Root Directory | **enabled** (required: the app uses `file:../sdk`) |
| Install Command | `npm --prefix ../sdk ci && npm --prefix ../sdk run build && npm ci` |
| Build Command | `next build` (default) |
| Output Directory | `.next` (default) |
| Node.js version | 22.x or 24.x (both satisfy `>=20.9`) |
| Production branch | `main` |

Do not add a `vercel.json`. The defaults plus the settings above are enough;
`next.config.js` already widens the Turbopack root and transpiles the Stellar
packages.

## Environment variables

Set these for Production and Preview. All are public values.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_STELLAR_NETWORK` | `testnet` |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` |
| `NEXT_PUBLIC_RPC_URL` | `https://soroban-testnet.stellar.org` |
| `NEXT_PUBLIC_ALLOW_MAINNET` | `false` |
| `NEXT_PUBLIC_SOULBOUND_CONTRACT` | `CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY` |
| `NEXT_PUBLIC_CREDENTIAL_CONTRACT` | `CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V` |
| `NEXT_PUBLIC_REPUTATION_CONTRACT` | `CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2` |
| `NEXT_PUBLIC_AGGREGATOR_CONTRACT` | `CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE` |

No other variable is needed, and no backend secret belongs in Vercel.

## Steps

### Option A — CLI (no Git push needed)

```bash
npm i -g vercel          # 69.x verified locally
cd app
vercel link              # create/link the project, root directory = app
vercel env add NEXT_PUBLIC_STELLAR_NETWORK production
# ...repeat for each variable above, then again with `preview`
vercel deploy --prod
```

`vercel link` and `vercel deploy` need an interactive login or a
`VERCEL_TOKEN`. In this environment there is no token, so the owner must run
this or provide one.

### Option B — Git integration

1. Push the branch that contains this work.
2. Import the repository in Vercel.
3. Set Root Directory to `app` and enable "Include source files outside of the
   Root Directory in the Build Step".
4. Paste the install command above.
5. Add the eight public variables for Production and Preview.
6. Deploy. Vercel then builds every push.

## What the build does

- `npm --prefix ../sdk ci && npm --prefix ../sdk run build` produces `sdk/dist`,
  which the `file:../sdk` dependency resolves to.
- `npm ci` installs the app from `app/package-lock.json`.
- `next build` compiles the app. The page is `force-dynamic` because the CSP
  nonce is generated per request by `app/src/proxy.ts`.

Reproduced in a clean clone on 2026-12-12: install and build both passed with
the Testnet contract IDs.

## Verification after deploy

1. `curl -sI https://<domain>/` returns 200 and a `content-security-policy`
   header containing `nonce-`.
2. The page shows "Stellar Testnet", the RPC URL, and four contract links.
3. Open one explorer link; the contract page must resolve.
4. Connect Freighter on Testnet; the dashboard must show a profile, not an
   error.
5. Browser console must be free of CSP violations.
6. Check that no `S...` secret appears in the deployed JS bundles.

## Custom domain

Add it under Project → Domains. Vercel issues the certificate. No application
change is needed: the app has no absolute URLs and no `localhost` references.
