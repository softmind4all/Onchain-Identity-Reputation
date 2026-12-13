# Vercel Deployment

Status: **deployed on 2026-12-12.**

| Item | Value |
|---|---|
| Production URL | <https://onchain-identity-app.vercel.app> |
| Deployment URL | `onchain-identity-rlk9lzcfz-w3-c7-g-five.vercel.app` |
| Vercel project | `onchain-identity-app` (team `w3-c7-g-five`) |
| Git connection | **not connected** — the token used has no access to the GitHub repo; owner must run `vercel git connect` |

How it was built: CLI deploy from the repository root, with the project's
Root Directory set to `app` and the custom install command below. The CLI
uploads the whole repository, so `sdk/` is present for `file:../sdk`.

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

These are the live values. The Vercel project `onchain-identity-app` was set to
the four Deployment 2 contract IDs on 2026-12-13, and a production deployment of
the current commit is live at `https://onchain-identity-app.vercel.app`. See
`docs/evidence/vercel-deployment2.txt` for the commands and the live reads.

Set these for Production and Preview. All are public values.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_STELLAR_NETWORK` | `testnet` |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` |
| `NEXT_PUBLIC_RPC_URL` | `https://soroban-testnet.stellar.org` |
| `NEXT_PUBLIC_ALLOW_MAINNET` | `false` |
| `NEXT_PUBLIC_SOULBOUND_CONTRACT` | `CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5` |
| `NEXT_PUBLIC_CREDENTIAL_CONTRACT` | `CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH` |
| `NEXT_PUBLIC_REPUTATION_CONTRACT` | `CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU` |
| `NEXT_PUBLIC_AGGREGATOR_CONTRACT` | `CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME` |
| `NEXT_PUBLIC_API_URL` | optional; the oracle API base URL, for example `https://onchain-identity-oracle.onrender.com` |

No other variable is needed, and no backend secret belongs in Vercel. If you
set `NEXT_PUBLIC_API_URL`, also set `CORS_ALLOWED_ORIGINS` on the API to this
app's exact origin, or the browser blocks the read.

## Steps

### Option A — CLI (used for the live deployment)

Run from the repository root, not from `app/`:

```bash
cd <repo-root>
vercel link --project onchain-identity-app   # creates .vercel/ at the root
# set project settings: rootDirectory=app, install command as above
# add the eight variables for production and preview, then:
vercel deploy --prod
```

The CLI uploads the whole repository, so `sdk/` is available to the install
command. A deploy from `app/` alone cannot see `../sdk`.

`vercel build --prebuilt` from `app/` fails in this layout (it looks for
`app/app/.next`), so use a normal remote build.

Project settings can also be set with the REST API:

```bash
curl -X PATCH "https://api.vercel.com/v9/projects/<project>?teamId=<team>" \
  -H "Authorization: Bearer $VERCEL_TOKEN" -H 'Content-Type: application/json' \
  -d '{"rootDirectory":"app","installCommand":"npm --prefix ../sdk ci && npm --prefix ../sdk run build && npm ci","buildCommand":"next build"}'
```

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
