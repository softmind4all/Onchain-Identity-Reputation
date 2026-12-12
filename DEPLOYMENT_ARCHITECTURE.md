# Deployment Architecture

Status 2026-12-12: the frontend is live on Vercel at
<https://onchain-identity-app.vercel.app>, on Stellar Testnet. The backend
image and Render Blueprint are prepared and verified locally, but no backend
is deployed yet. See `DEPLOYMENT_READINESS_REPORT.md` for the open items.

## Components

| Component | Location | Runtime | Host |
|---|---|---|---|
| Next.js app | `app/` | Node.js 20.9+ (tested 24), per-request rendering | Vercel |
| TypeScript SDK | `sdk/` | Build-time library, consumed as `file:../sdk` | Built during the app build |
| Oracle + read API | `backend/` | Long-running Express process | Docker web service (Render, prepared) |
| Shared store | managed | Redis-compatible | Render Key Value (prepared) |
| Contracts | `contracts/` | Soroban WASM, already deployed | Stellar Testnet |
| TTL keeper | `backend/scripts/ttl-keeper.mjs` | Scheduled job, signs transactions | Render cron job or external scheduler |
| CI | `.github/workflows/` | GitHub Actions | GitHub |

There is no database. State lives in the Soroban contracts; the backend keeps
only rate-limit counters and idempotency keys in Redis.

## Why the frontend can be on Vercel alone

The app reads contracts directly over Soroban RPC and signs through the
user's Freighter extension. It does not call the backend API. So a visitor can
connect a wallet, read their identity, reputation and credentials, and submit
transactions when Vercel is the only thing running.

The backend is therefore not on the critical path for the public demo. It is
needed for integrator read endpoints (`/v1/*`) and for oracle/admin
operations.

## Why the backend cannot be on Vercel

- It is a long-running Express server with in-process rate limiting per
  replica; Vercel functions are short-lived and scale per request.
- It needs Redis-backed rate limits and idempotency shared across instances.
- `POST /signals/:address` signs and submits Stellar transactions with a
  secret key. That key must not sit in a browser-facing build, and the call
  can exceed a serverless function budget.
- The TTL keeper runs on a schedule.

## Request flow

```text
Browser (Vercel-hosted Next.js)
  ├── Freighter extension ──> signs XDR locally
  └── HTTPS ──> Soroban RPC (soroban-testnet.stellar.org)
                 └──> identity-aggregator, reputation-score,
                      credential-registry, soulbound-token (Testnet)

Integrator ──> HTTPS ──> Oracle API (Docker host)
                 ├──> Soroban RPC (reads, simulations)
                 ├──> Horizon (account/transaction history)
                 └──> Redis (rate limits, idempotency)
```

## Trust boundaries

| Boundary | Control |
|---|---|
| Browser to wallet | Private key never leaves Freighter; the app only receives signatures |
| Browser to RPC | Public read-only simulation and signed XDR submission |
| Integrator to API | `x-api-key` on mutating endpoints, constant-time compare, 401/503 split |
| API to Redis | Internal network only; no public exposure |
| API to chain | Oracle/admin/keeper secrets held in the host's env store |

## Build and dependency wiring on Vercel

The app depends on the SDK through `file:../sdk`, and `sdk/dist` is a build
artifact that is not committed. A Vercel project must therefore:

1. Use Root Directory `app`.
2. Enable "Include source files outside of the Root Directory in the Build Step".
3. Install with `npm --prefix ../sdk ci && npm --prefix ../sdk run build && npm ci`.
4. Build with the default `next build`.

That sequence was reproduced in a clean clone: install and build both passed.
See `VERCEL_DEPLOYMENT.md`.

## Environments

| Environment | Frontend | Backend | Chain |
|---|---|---|---|
| Preview | Vercel preview deploys, Testnet contracts | Not deployed | Testnet |
| Production | Vercel production branch, Testnet contracts | Docker web service + Redis | Testnet |
| Mainnet | Not part of this task | Not part of this task | Refused by default |

Preview deployments must not receive oracle, admin or Redis credentials. The
frontend needs no secret, so previews can run with public values only.
