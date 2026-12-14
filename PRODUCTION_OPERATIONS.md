# Production Operations

## Service map

| Service | Health signal | Owner action |
|---|---|---|
| Vercel frontend | HTTP 200 on `/`, CSP header present | Redeploy or roll back |
| Oracle API | `GET /health` returns `status: ok` | Restart, roll back, check Redis |
| Redis | API boots and reports `rateLimitStore: redis` | Restore the store |
| Stellar Testnet | `scripts/verify-testnet-evidence.sh` passes | Investigate, never redeploy blindly |
| TTL keeper | Job exit code 0, entry TTLs extended | Re-run with `KEEPER_SECRET` |

## Health checks

```bash
curl -s https://<api-host>/health | jq
curl -s https://<api-host>/metrics | head
curl -sI https://<frontend-host>/ | grep -i content-security-policy
```

`/health` reports whether oracle submission and issuer management are
configured. `false` is a valid state for a read-only deployment.

## Monitoring

- `/metrics` exposes Prometheus text: request counts, latency and error
  totals per route.
- `ALERT_WEBHOOK_URL` receives alert events such as
  `api_key_not_configured`. If it is unset, alerts are logged only.
- Audit log lines record API-key failures, idempotency replays, rate-limit
  trips and transaction submissions. They never include secret values.

Recommended alerts:

1. `/health` non-200 for 2 minutes.
2. 401 rate above baseline on admin routes.
3. Alert event `api_key_not_configured` (means a deployment lost a key).
4. Oracle submission failures for 15 minutes.
5. `reputation-score` or `aggregator` read errors above 5% of `/v1` traffic.

## Rate limiting and idempotency

- `RATE_LIMIT_MAX` (default 120) per `RATE_LIMIT_WINDOW_MS` (default 60 s) per
  client IP.
- `RATE_LIMIT_STORE` and `IDEMPOTENCY_STORE` must be `redis` with more than one
  replica. The process refuses to start when Redis is configured but
  unreachable.
- `TRUST_PROXY` must match the host's proxy hop count, otherwise clients can
  spoof `X-Forwarded-For` and evade limits.

## Key management

- `ORACLE_SECRET`, `ADMIN_SECRET`, `KEEPER_SECRET` live only in the host's
  secret store. Testnet keys only.
- Rotate with `<NAME>_PREVIOUS` as described in
  `ENVIRONMENT_VARIABLES_REFERENCE.md`.
- The admin is a single key today. Until a multisig migration is applied, a
  lost admin key means the deployed contracts cannot be administered. Treat
  the key as high-value even on Testnet.
- The frontend needs no secret. If one ever appears in a `NEXT_PUBLIC_`
  variable, rotate it and rebuild immediately.

## Scheduled jobs

TTL keeper (`backend/scripts/ttl-keeper.mjs`) extends storage entry TTLs with
sequential signed `extendFootprintTtl` transactions so contract data does not
expire. Run it on a schedule (for example every 6 hours) with `KEEPER_SECRET`;
`TTL_KEEPER_EXTEND_TO` defaults to 100,000 ledgers. See `docs/ttl-keeper.md`.

## Routine tasks

| Cadence | Task |
|---|---|
| Daily | Check `/health` and Vercel deployment status |
| Weekly | Inspect `/metrics` error rate and alert history |
| Monthly | Run `scripts/verify-testnet-evidence.sh` |
| Monthly | `npm audit` in `app`, `backend`, `sdk`; update patch versions |
| Before each release | Lint, type check, unit tests, build, then deploy |

## Incident first steps

1. Is it the frontend, the API, Redis, or the chain? Check in that order.
2. If a deploy caused it, roll back (`ROLLBACK_GUIDE.md`).
3. If reads fail on chain, run `scripts/verify-testnet-evidence.sh` before
   changing configuration. The contracts may not have changed at all.
4. Never redeploy a contract, rotate an admin key or switch network to "fix"
   an outage without a written plan.
