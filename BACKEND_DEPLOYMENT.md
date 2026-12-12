# Backend Deployment

The oracle API is a long-running Express service. It does not run on Vercel.
A Docker image and a Render Blueprint are prepared; neither is applied.

## Image

`backend/Dockerfile` builds from the repository root because the service
depends on the local `sdk` package.

```bash
docker build -f backend/Dockerfile -t onchain-identity-oracle .
docker run -p 3001:3001 --env-file .env onchain-identity-oracle
```

Verified locally on 2026-12-12: the image built, the container reported
`healthy`, `/health` returned `status: ok`, and `/v1/identity/<address>`
returned live Testnet data.

## Render Blueprint

`render.yaml` defines:

- `onchain-identity-oracle` — Docker web service, health check `/health`
- `onchain-identity-redis` — Key Value (Redis-compatible), internal access only

Apply it from the Render dashboard: New → Blueprint → connect the repository.
`sync: false` variables are prompted for and stored by Render, not committed.

Required dashboard values:

| Variable | Meaning |
|---|---|
| `STELLAR_SOURCE_ACCOUNT` | Public key of a funded Testnet account used for read simulations |
| `ORACLE_SECRET` | Testnet key for signal submission (optional; leave empty for a read-only API) |
| `ADMIN_SECRET` | Testnet key for issuer/oracle management (optional) |
| `KEEPER_SECRET` | Testnet key for the TTL keeper job (optional) |
| `ALERT_WEBHOOK_URL` | Optional alert destination |

Without `ORACLE_SECRET` and `ADMIN_SECRET`, the service still serves every
`/v1/*` read endpoint and reports `oracleSubmission: false` on `/health`.
That is the safe state for a public demo: no signing key on the host.

## Alternative hosts

The image is portable. On Fly.io, Railway, Cloud Run or plain Docker:

- Build from the repository root with `backend/Dockerfile`.
- Set `PORT` to the port the platform expects.
- Set `RATE_LIMIT_STORE=redis` and `IDEMPOTENCY_STORE=redis` with `REDIS_URL`.
- Set `TRUST_PROXY` to the platform's proxy hop count (for example `1`).
- Point the health check at `/health`.

## Production requirements

| Requirement | How it is met |
|---|---|
| HTTPS | Terminated by the host; no TLS in the app |
| CORS | No CORS middleware: the API is meant for server-side integrators. Add an allowlist only if a browser must call it |
| API keys | `x-api-key`, constant-time compare, `503` when unset, `401` when wrong |
| Rate limiting | Per-IP, `redis` store in production, configurable window and max |
| Idempotency | Redis store shared by all replicas; per-instance `memory` is refused in production by configuration |
| Connection pooling | The Redis client keeps a single multiplexed connection; Horizon and RPC use short-lived HTTPS calls |
| Health check | `GET /health` |
| Error shape | JSON `{ error, code }` for every failure path |
| Validation | Stellar address regex on path params, 64 kb JSON limit, pagination bounds |
| Logging | Structured audit log lines, no secret values |
| Metrics | `GET /metrics` (Prometheus text) |
| Graceful failure | `SIGTERM` closes the server and Redis clients; Redis failure at boot exits non-zero |

## Do not

- Do not expose `POST /signals`, `POST /issuers`, `DELETE /issuers`,
  `POST /oracles` or `DELETE /oracles` without their API keys configured. If a
  key is missing the service answers `503`, so the endpoints stay closed.
- Do not run production with the `memory` stores behind more than one replica.
- Do not put `ORACLE_SECRET` or `ADMIN_SECRET` in a Vercel project.
