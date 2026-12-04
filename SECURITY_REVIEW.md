# Security Review

**Review date:** 2026-12-04
**Scope:** Soroban contracts, TypeScript SDK, oracle backend, Next.js frontend,
dependency tree, CI configuration, and the public Testnet deployment.
**Method:** source review, `npm audit` across all packages, the existing
engineering audit in [`docs/audit.md`](docs/audit.md), and local execution of
the full test suite.

This is an **internal review**. It is not an independent security audit, and no
such audit has been performed. Nothing in this document should be read as a
Mainnet readiness claim.

---

## 1. Executive summary

The protocol is functional on Testnet and its known authorization and state
invariants are enforced in code and covered by tests. The most significant risks
remain architectural rather than code-level:

1. A trusted-oracle majority can move the median reputation score.
2. The live Testnet admin is a single key; the multisig runbook exists but has
   not been applied to the live contracts.
3. There is no independent audit, no timelock, and no contract upgrade/migration
   strategy.
4. The backend had no request rate limiting; this review adds a dependency-free
   limiter with tests, but it is process-local.

The dependency audit is now clean: all three npm packages report **0
vulnerabilities**, down from 30 advisories across the workspace. No
`npm audit fix --force` and no dependency downgrade was used.

---

## 2. Trust model

| Actor | Capability | Trust assumption |
|---|---|---|
| Contract admin | Initialize, whitelist issuers/oracles, revoke tokens, tune quorum | Honest, key-compromise-resistant |
| Issuer | Issue/replace its own credentials for a subject | Whitelisted and accountable |
| Oracle | Submit reputation signals for any subject | Honest; quorum limits any single oracle |
| Subject | Hold a token and credentials | Cannot forge issuer or oracle actions |
| Backend operator | Holds `ORACLE_SECRET` / `ADMIN_SECRET` | Secrets kept out of the frontend and VCS |

Soroban `require_auth()` is enforced for every privileged contract write. The
SDK signs prepared transactions; the backend signs with keypairs loaded from the
environment. The frontend never receives a secret key: it delegates signing to
Freighter.

---

## 3. Contract findings

Carried forward from [`docs/audit.md`](docs/audit.md), with current status.

| ID | Finding | Severity | Status |
|---|---|---|---|
| C-1 | `initialize` could be front-run because it did not require admin auth | Critical | Fixed; `admin.require_auth()` in all four contracts, single-use initialization. Residual: split deploy/initialize transactions are still exposed unless the admin is a multisig. |
| H-1 | No TTL management; state could archive | High | Fixed; TTL bumped on access with a 100-ledger threshold and 100,000-ledger extension. Residual: no automated keeper. |
| H-2 | Any whitelisted issuer could overwrite another issuer's credential | High | Fixed; only the original issuer may replace a credential. |
| H-3 | Self-issued credentials were accepted | High | Fixed; `issuer == subject` rejected. |
| H-4 | A single oracle could set arbitrary signals | High | Mitigated; per-oracle storage, configurable quorum, median aggregation, [0,100] input clamp, [0,1000] output clamp, events. Residual: a compromised majority still moves the median; no dispute window. |
| M-1 | Expired credentials counted as active | Medium | Fixed; active count skips expired entries. |
| M-2 | Empty credential type / arbitrary hash length accepted | Medium | Fixed; non-empty type, exactly 32-byte hash. |
| M-3 | Expiry test encoded incorrect semantics | Medium | Fixed; future expiry, ledger advance, explicit invalid assertion. |
| M-4 | SDK methods were stubs | Medium | Fixed; real simulate/prepare/sign/send/confirm flow. |
| M-5 | SDK could not parse current Testnet transaction meta | Medium | Fixed; `@stellar/stellar-sdk` 17.5.0. |
| M-6 | Account age used `last_modified_time` | Medium | Fixed; first transaction `created_at`. |
| M-7 | Only 3 of 5 signals computed; history truncated | Medium | Fixed; all five signals, pagination to 500 tx. Governance remains a heuristic proxy. |
| M-8 | Oracle write and issuer management were absent/unauthenticated | Medium | Fixed; API-key gated writes, confirmed on chain. |
| M-9 | Next.js version vulnerable and could not parse the SDK | Medium | Fixed; now Next.js 16.5.0. |
| L-1 | `contracts/shared` constants/errors unused | Low | Open; no correctness impact. |
| L-2 | Documentation overstated implementation | Low | Fixed. |
| L-3 | Missing LICENSE / CODE_OF_CONDUCT | Low | Fixed. |
| I-1 | No independent audit, no Mainnet | Informational | Open by design. |

### Admin and key management

- Live Testnet contracts use a single Testnet admin key. The 2-of-3 multisig
  runbook and scripts were exercised on a separate stack, not applied to the
  live contracts ([`docs/multisig-admin.md`](docs/multisig-admin.md)).
- There is no timelock on admin actions.
- Admin/oracle secrets are supplied through environment variables; no secret is
  committed. `.env`, `.env.local`, and `deployments/` are git-ignored.

### Upgrade and migration

The contracts have no upgrade or state-migration mechanism. Today an upgrade
means deploying new contracts and rotating references in the aggregator, as was
done for credential-registry v2 and reputation-score v3. This is documented but
not yet a governed process.

---

## 4. Backend review

### Authentication and input handling

- `POST`/`DELETE` routes require `x-api-key` compared against an environment
  value. A missing configuration returns `503` rather than allowing the request.
- Stellar addresses are validated against `^G[A-Z2-7]{55}$`.
- JSON bodies are capped at 64 KB.
- Horizon requests have a 10 s timeout and bounded exponential-backoff retries;
  404 is treated as "not found".
- Write paths sign only with server-side keys and confirm the transaction before
  responding.

### Rate limiting (added in this review)

Previously the API had no request throttling. A dependency-free fixed-window
limiter is now mounted on all routes except `/health`:

| Environment variable | Default | Meaning |
|---|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` | Window length in milliseconds |
| `RATE_LIMIT_MAX` | `120` | Requests per window per client key |

Responses include `RateLimit-Limit`, `RateLimit-Remaining`, and
`RateLimit-Reset`; rejected requests return **HTTP 429** with `Retry-After` and
`{ "error": "rate limit exceeded", "retryAfterSeconds": N }`. Explicit tests
cover the 429 path, headers, window reset, per-client isolation, and the
`/health` exemption.

**Limitations:**

- Counters are in-memory and per process. A multi-instance deployment enforces
  the quota per instance; move counters to a shared store (e.g. Redis) before
  horizontal scaling.
- The key is `req.ip`. Behind a reverse proxy, Express must be configured with
  an explicit trusted proxy list, otherwise all clients may share the proxy's
  address. This is not configured yet and is a deployment prerequisite.
- The limiter is a DoS mitigation, not authentication.

### Residual backend risks

- No request idempotency for `POST /signals/:address`; a retry submits again
  (the contract replaces that oracle's values rather than double counting, which
  limits impact).
- No structured audit log or metrics endpoint.
- Secrets live in process environment; no secret manager or rotation.
- The governance signal is a `manage_data` prefix heuristic, not a canonical
  governance index.
- `GET /signals/:address` is unauthenticated by design and can be used for
  enumeration/scraping; consider auth or stricter throttling before production.

---

## 5. SDK and frontend review

- The SDK simulates reads and prepares, signs, submits, and polls writes with a
  bounded timeout. It throws on simulation errors, restore-required state,
  rejection, failure, or timeout.
- `convert.ts` now accepts `unknown` and normalizes through a single record
  guard; the ESLint configuration rejects `any`, unused variables, and unused
  imports.
- The frontend delegates all signing to Freighter and holds no secret material.
- The browser bundle still pulls in Node-only keypair code through the SDK. A
  browser-only SDK entry point remains a follow-up.
- No Content Security Policy, network guard (Mainnet/Testnet), or role-aware UI
  is implemented yet.

---

## 6. Dependency audit

`npm audit` was run in `sdk/`, `backend/`, and `app/` before and after the
dependency work. All advisories were resolved without `--force` and without
downgrading direct dependencies.

| Package | Before | After | Main changes |
|---|---|---|---|
| `sdk` | 4 (2 high, 2 critical) | **0** | Dev-only transitive bumps (`handlebars`, `js-yaml`, `cross-spawn`, `brace-expansion`) |
| `backend` | 14 (4 low, 2 moderate, 6 high, 2 critical) | **0** | Express `4.19.2` → `4.22.3`, transitive bumps |
| `app` | 12 (1 low, 1 moderate, 8 high, 2 critical) | **0** | Next.js `14.2.35` → `16.5.0`, React `18.3.1` → `19.3.1`, transitive bumps |

Current direct versions:

| Package | Version |
|---|---|
| Next.js | 16.5.0 |
| React / React DOM | 19.3.1 |
| Express | 4.22.3 |
| @stellar/stellar-sdk | 17.5.0 |
| TypeScript | 5.9.3 (resolved) |
| ESLint | 10.16.0 |
| typescript-eslint | 8.74.0 |
| Jest | 29.7.0 |

**Not covered:** Rust crate advisories were not scanned with `cargo audit`
(tool not installed in this environment), and container/OS packages are out of
scope. Run `cargo audit` in CI before production.

---

## 7. Secrets and repository hygiene

- No private key, seed phrase, or API key is present in tracked files.
- Public Testnet addresses, contract IDs, and transaction hashes are safe to
  publish and are recorded in
  [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).
- `.gitignore` excludes `.env`, `.env.local`, `deployments/`, build output, and
  WASM artifacts.
- CI reads secrets from GitHub Actions secrets; the Testnet E2E workflow is
  manual (`workflow_dispatch`).

---

## 8. Outstanding security issues

Ordered by priority:

1. **No independent security audit** (blocking for Mainnet).
2. **Live admin is a single key**; no timelock; multisig not migrated.
3. **Oracle decentralization incomplete**: both quorum operators are run by this
   project; no dispute window or per-oracle reputation.
4. **No contract upgrade/migration strategy.**
5. **Rate limiter is process-local** and `trust proxy` is unset.
6. **No backend idempotency, structured logs, metrics, or secret manager.**
7. **Frontend hardening gaps**: CSP, network guard, role-aware UI, browser-only
   SDK entry point.
8. **`contracts/shared` is dead code**; wire it in or remove it.
9. **Rust dependencies not covered by `cargo audit` in this review.**

---

## 9. Recommended next steps

1. Commission an independent audit of contracts, oracle trust, and admin flows.
2. Migrate the live admin to 2-of-3 multisig and add a timelock.
3. Add independent oracle operators, provenance, and a dispute window.
4. Define and test an upgrade/migration process.
5. Harden backend operations: shared-store rate limiting, trusted proxy config,
   idempotency keys, structured audit logs, metrics, and a secret manager.
6. Add `cargo audit` and `npm audit --audit-level=high` to CI.
7. Add a CSP and a network guard to the frontend.
