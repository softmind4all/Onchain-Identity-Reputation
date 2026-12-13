# Environment Variables Reference

All variables read by the source, grouped by where they are consumed.
Names come from `app/src`, `backend/src` and `sdk/src`; no value in this file
is a secret.

Scope legend:
- **Public** — inlined into the browser bundle. Never a secret.
- **Server** — backend process only.
- **Secret** — server-only and sensitive. Store it in the host dashboard.

## Frontend (`app/`, build time)

| Variable | Required | Scope | Default | Notes |
|---|---|---|---|---|
| `NEXT_PUBLIC_STELLAR_NETWORK` | No | Public | `testnet` | `testnet` or `mainnet` only |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | No | Public | network default | Must match the network or the app refuses to run |
| `NEXT_PUBLIC_RPC_URL` | Yes on mainnet | Public | `https://soroban-testnet.stellar.org` | Also added to the CSP `connect-src` |
| `NEXT_PUBLIC_ALLOW_MAINNET` | No | Public | unset | Mainnet is refused unless exactly `true` |
| `NEXT_PUBLIC_SOULBOUND_CONTRACT` | Yes | Public | empty | Empty means the client throws `contract ID is not configured` |
| `NEXT_PUBLIC_CREDENTIAL_CONTRACT` | Yes | Public | empty | Same |
| `NEXT_PUBLIC_REPUTATION_CONTRACT` | Yes | Public | empty | Same |
| `NEXT_PUBLIC_AGGREGATOR_CONTRACT` | Yes | Public | empty | Same |
| `NEXT_PUBLIC_API_URL` | No | Public | empty | Base URL of the oracle API. When set, the profile page also shows the API view and its origin is added to the CSP `connect-src` |
| `NODE_ENV` | No | Build/runtime | set by Next | Production build and CSP mode |

`next.config.js` reads no environment variable. The CSP middleware reads
`NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_API_URL` and `NODE_ENV` at request time on
the server.

## Backend (`backend/`)

### Network and contracts

| Variable | Required | Scope | Default |
|---|---|---|---|
| `SOROBAN_RPC_URL` | No | Server | `https://soroban-testnet.stellar.org` |
| `HORIZON_URL` | No | Server | `https://horizon-testnet.stellar.org` |
| `NETWORK_PASSPHRASE` | No | Server | `Test SDF Network ; September 2015` |
| `HORIZON_TIMEOUT_MS` | No | Server | `10000` |
| `HORIZON_RETRIES` | No | Server | `3` |
| `SOULBOUND_CONTRACT` | Yes for reads | Server | empty |
| `CREDENTIAL_CONTRACT` | Yes for reads | Server | empty |
| `REPUTATION_CONTRACT` | Yes for reads | Server | empty |
| `AGGREGATOR_CONTRACT` | Yes for reads | Server | empty |
| `STELLAR_SOURCE_ACCOUNT` | Yes for `/v1/*` without a secret | Public key | unset |

An endpoint whose contract is missing returns `CONTRACT_NOT_CONFIGURED`
instead of failing at boot.

### Server

| Variable | Required | Scope | Default |
|---|---|---|---|
| `PORT` | No | Server | `3001` |
| `NODE_ENV` | No | Server | unset |
| `TRUST_PROXY` | Yes behind a proxy | Server | unset (do not trust `X-Forwarded-For`) |
| `RATE_LIMIT_STORE` | Yes | Server | `memory` |
| `RATE_LIMIT_WINDOW_MS` | No | Server | `60000` |
| `RATE_LIMIT_MAX` | No | Server | `120` |
| `IDEMPOTENCY_STORE` | Yes | Server | `memory` |
| `IDEMPOTENCY_TTL_MS` | No | Server | 10 minutes (implementation default) |
| `CORS_ALLOWED_ORIGINS` | No | Server | empty (no cross-origin reads) | Exact origins, comma separated. A `*` entry is ignored |

`RATE_LIMIT_STORE` and `IDEMPOTENCY_STORE` accept `memory` or `redis`. `memory`
is correct for one instance only. With `redis`, the service fails fast at
startup if the store is unreachable, rather than silently using per-instance
counters.

### Secrets

| Variable | Used by | Notes |
|---|---|---|
| `ORACLE_SECRET` | `POST /signals/:address` | Testnet key with a minimal balance |
| `ADMIN_SECRET` | `POST/DELETE /issuers`, `/oracles` | Admin key; current Testnet admin is a single key |
| `KEEPER_SECRET` | TTL keeper job | Also used as the read source account if set |
| `ORACLE_SECRET_PREVIOUS` | Rotation window | Accepted alongside the current value |
| `ADMIN_SECRET_PREVIOUS` | Rotation window | Same |
| `REDIS_URL` | Redis stores | Contains credentials; mark as secret |
| `ALERT_WEBHOOK_URL` | Alerting sink | May contain a token in the path |

## SDK

The SDK reads no environment variable. It is configured through the
`StellarIdentityConfig` object the caller builds. `sdk/src/__tests__` uses
`STELLAR_IDENTITY_E2E`, `STELLAR_ADMIN_SECRET`, `STELLAR_RPC_URL`,
`STELLAR_NETWORK_PASSPHRASE`, `SOULBOUND_CONTRACT`, `CREDENTIAL_CONTRACT`,
`REPUTATION_CONTRACT`, `AGGREGATOR_CONTRACT` for the opt-in integration test.

## CI/CD

| Variable / secret | Where | Purpose |
|---|---|---|
| `STELLAR_ADMIN_SECRET` | GitHub secret | Testnet E2E workflow only |
| `SOULBOUND_CONTRACT` and 3 more | GitHub variables | Testnet E2E workflow only |
| `GITLEAKS_LICENSE` (optional) | GitHub secret | Security workflow |

Deployment credentials (`VERCEL_TOKEN`, Render API key or GitHub App) are not
in the repository and are not needed by the application at runtime.

## Rules

1. No variable that holds a secret may start with `NEXT_PUBLIC_`.
2. No signing key may be available to the frontend build.
3. Commit only this file and `.env.example`; both contain placeholders.
4. `.env`, `.env.local` and `backend/.env` are gitignored.
5. Preview deployments get public values only.

## Rotation

1. Set `<NAME>_PREVIOUS` to the current value.
2. Set `<NAME>` to the new value and redeploy.
3. Confirm clients use the new value.
4. Remove `<NAME>_PREVIOUS` and redeploy.

Rotate now: any key ever pasted into chat, an issue, a log or a commit. The
repository history contains no `.env` file and no secret key (checked
2026-12-12), but keys outside the repository are the user's responsibility.
