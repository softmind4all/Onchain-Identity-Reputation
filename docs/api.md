# Protocol API

The backend serves two surfaces from one process:

| Surface | Prefix | Auth | Purpose |
|---|---|---|---|
| Protocol reads | `/v1` | none (rate limited) | Identity, credential, reputation, dispute and oracle state for integrators |
| Oracle operations | `/signals`, `/issuers`, `/oracles` | `x-api-key` | Submission and administration (unchanged) |
| Operations | `/health`, `/metrics` | none | Liveness and Prometheus metrics |

The `/v1` endpoints are read-only. They simulate contract calls through the
SDK and never sign or submit a transaction.

## Browser access (CORS)

Cross-origin reads are off by default. Set `CORS_ALLOWED_ORIGINS` to a
comma-separated list of **exact** origins, for example
`https://onchain-identity-app.vercel.app`. An allowed origin then gets
`Access-Control-Allow-Origin`, `Vary: Origin` and
`Cross-Origin-Resource-Policy: cross-origin`. A `*` entry is ignored, and only
`GET`, `HEAD` and `OPTIONS` are advertised. Oracle writes always need the
`x-api-key` header; CORS never grants write access.

The frontend uses this when `NEXT_PUBLIC_API_URL` is set: the profile page
shows the API view next to the direct contract read and reports a disagreement.

## Versioning

`/v1` is stable. Additive response fields are not a breaking change; removing
or renaming a field or changing a status value creates `/v2`. Clients should
ignore unknown fields.

## Errors

All errors are JSON with a stable `code`:

| Status | `code` | Meaning |
|---|---|---|
| 400 | `INVALID_ADDRESS` | Not a valid Stellar account address |
| 400 | `INVALID_PAGINATION` | `limit` outside 1–500 or negative `offset` |
| 404 | `NOT_FOUND` | Queried subject has no record |
| 502 | `UPSTREAM_ERROR` | RPC/Horizon/contract read failed; retry with backoff |
| 503 | `CONTRACT_NOT_CONFIGURED` | Endpoint needs a contract ID this deployment lacks |
| 503 | `RESTORE_REQUIRED` | Soroban archived the entry; run the TTL keeper |

`CONTRACT_NOT_CONFIGURED` and `RESTORE_REQUIRED` are operator problems, not
caller problems: retrying immediately will not help.

## Endpoints

### `GET /v1/contracts`

Deployment metadata: RPC URL, network passphrase, configured contract IDs,
score version and weights. Use it to verify you are talking to the network you
expect.

### `GET /v1/identity/:address`

```json
{
  "address": "G...",
  "profile": { "hasSoulbound": true, "reputationScore": 445, "credentialCount": 2 },
  "source": "identity-aggregator"
}
```

`reputationScore` is the aggregator's on-chain view at read time.

### `GET /v1/credentials/:address`

Active credential count, excluding expired credentials.

```json
{ "address": "G...", "activeCount": 2, "source": "credential-registry" }
```

### `GET /v1/credentials/:address/:credentialType`

```json
{
  "address": "G...",
  "credentialType": "KYC",
  "status": "valid",
  "credential": {
    "issuer": "G...",
    "subject": "G...",
    "credentialType": "KYC",
    "contentHash": "ab12...",
    "issuedAt": 1799999000,
    "expiresAt": 1800000000,
    "issuerSuspended": false
  },
  "checkedAt": 1800000000,
  "source": "credential-registry"
}
```

`status` is one of:

| Value | Meaning |
|---|---|
| `valid` | Exists, unexpired (`expiresAt === 0` means no expiry) and the issuer is not suspended |
| `expired` | Exists but `expiresAt <= checkedAt`; not a verification pass |
| `issuer_suspended` | Exists and unexpired, but the issuer is suspended, so the contract `verify` returns false |
| `absent` | No record. Revocation deletes the record, so `absent` covers both "never issued" and "revoked"; revocation history is event-only |

`credential.issuerSuspended` is `true`, `false`, or `null`. `null` means the
deployed credential contract has no `is_suspended` method, so the API cannot
answer; older bytecode cannot have a suspended issuer, but do not read `null`
as proof that the issuer is active.

`contentHash` is the issuer's 32-byte commitment in hex. The API cannot verify
a document against it without the salt and canonical document, which are
off-chain by design.

### `GET /v1/issuers/:address`

```json
{ "address": "G...", "authorized": true, "source": "credential-registry" }
```

### `GET /v1/reputation/:address`

```json
{
  "address": "G...",
  "score": 445,
  "disputed": false,
  "disputeStatus": "clear",
  "dispute": null,
  "signals": {
    "txVolume": 40, "credentialCount": 60, "governanceVotes": 20,
    "accountAgeDays": 80, "defiInteractions": 10,
    "updatedAt": 1799999940, "oracleCount": 3
  },
  "oracleCount": 3,
  "minOracles": 2,
  "maxSignalAgeSeconds": 604800,
  "explanation": {
    "score": 445,
    "scoreVersion": 3,
    "computedFromSignals": 445,
    "weightedSum": 44500,
    "factors": [{ "signal": "txVolume", "value": 40, "weight": 250, "weighted": 10000 }],
    "notes": ["..."]
  },
  "source": "reputation-score"
}
```

Rules that matter to consumers:

- The contract returns `0` until at least `minOracles` fresh oracles have
  submitted, so a zero score can mean "no quorum", not "bad actor". Check
  `oracleCount` before interpreting it.
- A disputed subject returns `0` regardless of signals; `disputed: true`,
  `disputeStatus: "open"`.
- `disputeStatus: "unavailable"` means the deployed bytecode has no dispute
  method. It is **not** a clear result. In that case `disputed` is `null`; do
  not treat it as `false`.
- `score` is authoritative. `explanation.computedFromSignals` recomputes
  `min(1000, floor(sum(signal * weight) / 100))`; it can differ by a few points
  only if the contract changes weights, in which case `scoreVersion` also
  changes.
- Reputation is behavioural evidence, not a creditworthiness or trust
  guarantee.

### `GET /v1/disputes/:address`

```json
{ "address": "G...", "disputeStatus": "open", "disputed": true, "dispute": { "challenger": "G...", "openedAt": 1799999990 }, "source": "reputation-score" }
```

`disputeStatus` is `open`, `clear` or `unavailable`. `unavailable` returns
`disputed: null` and `dispute: null`; it never reports a false clear result.

### `GET /v1/oracles?limit=100&offset=0`

Paginated oracle registry with admin-attested provenance:

```json
{
  "total": 2, "limit": 100, "offset": 0,
  "oracles": [
    { "address": "G...", "provenance": { "name": "Acme", "url": "https://...", "recordedAt": 1799999000 } },
    { "address": "G...", "provenance": null }
  ],
  "minOracles": 2,
  "contractVersion": 3,
  "source": "reputation-score"
}
```

`provenance: null` means the admin has not attested an operator record; it does
not mean the oracle is unauthorized. A null-provenance oracle in a production
quorum is a policy violation, not a protocol error.

## Limits and abuse

The whole process is rate limited (`RATE_LIMIT_*`). Each `/v1` read is a
Soroban simulation, which costs RPC capacity, so run the API behind the shared
Redis limiter (`RATE_LIMIT_STORE=redis`) in multi-replica deployments and cache
hot reads at your edge if needed.

## What is not exposed yet

Event history, reputation history and credential revocation history require an
indexer; they are not served. Selective-disclosure proofs are not implemented.
See `docs/ECOSYSTEM_COVERAGE_AUDIT.md`.
