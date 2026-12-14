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
2. The live Testnet admin is a single key; a staged 2-of-3 migration script now
   exists (with a timelock window on the migration) but has not been applied to
   the live contracts.
3. There is no independent audit, no contract upgrade/migration strategy, and
   the on-chain timelock is implemented but not deployed or handed over.
4. The backend rate limiter now has a shared-store interface (memory default,
   Redis backend) and explicit `TRUST_PROXY` handling, but a multi-replica
   deployment still has to configure and operate Redis.

**Dependency status (re-checked 2026-12-07):** the runtime dependency tree is
clean — `npm audit --omit=dev` reports **0 vulnerabilities** in all three
packages and `npm audit --audit-level=high` passes. `npm audit` at low severity
now reports **19/18/18 moderate, dev-only** advisories for `glob <=14.0.5`
(GHSA-c6wh-w8c3-cv3g) pulled in through Jest 29. There is no non-breaking fix;
`npm audit fix --force` would downgrade Jest to 25, so it was not used. This is
test-tooling risk, not shipped-code risk. The earlier "0 vulnerabilities across
the board" statement was true on 2026-12-04 and is now stale.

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
| H-1 | No TTL management; state could archive | High | Fixed; TTL bumped on access with a 100-ledger threshold and 100,000-ledger extension. Residual: keeper now submits sequential signed `extendFootprintTtl` transactions, is unit tested and was live-rehearsed on Deployment 4 (11/11 SUCCESS); it still needs a maintained index, scheduling and an archival/restore drill; manual restore procedure in [`docs/ttl-keeper.md`](docs/ttl-keeper.md). |
| H-2 | Any whitelisted issuer could overwrite another issuer's credential | High | Fixed; only the original issuer may replace a credential. |
| H-3 | Self-issued credentials were accepted | High | Fixed; `issuer == subject` rejected. |
| H-4 | A single oracle could set arbitrary signals | High | Mitigated; per-oracle storage, configurable quorum, median aggregation, [0,100] input clamp, [0,1000] output clamp, events. ABI v3 adds admin-attested provenance and a dispute circuit breaker (score freezes at 0 pending review). Residual: a compromised majority still moves the median; provenance is an attestation, not proof. Live quorum is 2 and **one of the two oracles is the admin address**, so the current operators are not independent. See [`docs/oracle-operators.md`](docs/oracle-operators.md). |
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

### Oracle independence (verified read-only on 2026-12-04)

The live `reputation-score` reports `min_oracles = 2` and two oracle addresses:
`GB3OAG…MQINDY` (the current admin account) and `GDOAP6DZ…WLLEK`. Both are
operated by this project, and the admin key can submit signals directly. A 2-of-2
median controlled by one organization is **not** independent oracle
decentralization, even though the median mechanism itself is correct.

Per-oracle submissions are stored separately and the median is computed over
registered oracles only. The 20-test reputation suite now covers duplicate and
adversarial submissions, duplicate registration, removal of every stored
submission for an oracle, re-adding an oracle without restoring old data,
unknown-oracle removal, quorum changes in both directions, and two colluding
oracles against three honest ones. Provenance is limited to the public
`oracles()` addresses; there is no signed operator metadata or dispute window.

### Admin and key management

- Live Testnet contracts use a single Testnet admin key. The 2-of-3 multisig
  runbook and scripts were exercised on a separate stack, not applied to the
  live contracts ([`docs/multisig-admin.md`](docs/multisig-admin.md)).
- [`scripts/migrate-admin-to-multisig.sh`](scripts/migrate-admin-to-multisig.sh)
  now migrates the live admin in two stages: grant three signers at weight 1
  while the master key still works, then, after `TIMELOCK_SECONDS`, disable the
  master key and set thresholds to 2/2/2. It verifies each step against Horizon
  and refuses to finalize early or with a missing signer.
- **Timelock scope.** The 2-of-3 migration's delay covers the migration only.
  A real delay on future admin calls is implemented by
  [`contracts/timelock-controller`](contracts/timelock-controller): the 2-of-3
  account schedules calls, the contract enforces the delay, and anyone may
  execute after it. It is **not deployed**. `reputation-score` can hand over
  with `transfer_admin`; the live soulbound, credential and aggregator bytecode
  predates that function, so those three need the redeploy and state-migration
  plan in [`docs/timelock-controller.md`](docs/timelock-controller.md).
- **Contract-as-admin authorization.** A contract address cannot supply a
  transaction signature, so `initialize(timelock)` is impossible. Deployment
  initializes with the 2-of-3 account and then hands control to the timelock
  with `transfer_admin`; the handover is the one privileged action that is not
  delayed.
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

### Rate limiting

A fixed-window limiter is mounted on all routes except `/health`:

| Environment variable | Default | Meaning |
|---|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` | Window length in milliseconds |
| `RATE_LIMIT_MAX` | `120` | Requests per window per client key |
| `RATE_LIMIT_STORE` | `memory` | `memory` (per process) or `redis` (shared) |
| `REDIS_URL` | — | Required for `redis` |
| `TRUST_PROXY` | `false` | Hop count, `loopback`, or CIDR list |

Responses include `RateLimit-Limit`, `RateLimit-Remaining`, and
`RateLimit-Reset`; rejected requests return **HTTP 429** with `Retry-After` and
`{ "error": "rate limit exceeded", "retryAfterSeconds": N }`. Tests cover the
429 path, headers, window reset, per-client isolation, a store shared across
app instances, Redis key/expiry behavior, and the `/health` exemption.

**Limitations:**

- A multi-replica deployment must set `RATE_LIMIT_STORE=redis`; the memory
  default enforces the quota per instance. Startup fails if Redis is
  unreachable instead of silently falling back.
- `TRUST_PROXY` defaults to trusting nothing, so `X-Forwarded-For` cannot be
  spoofed. It must be set to the actual proxy topology in production;
  `TRUST_PROXY=true` trusts every hop and is not recommended.
- A store outage fails open (requests pass, the error is logged) so Redis
  cannot take the API down.
- The limiter is a DoS mitigation, not authentication.

### Residual backend risks

- `POST /signals/:address` now supports `Idempotency-Key`: a completed request
  is replayed inside `IDEMPOTENCY_TTL_MS` (default 5 minutes), an in-flight
  duplicate returns 409, and a 5xx is not cached so it can be retried. The
  store is process-local; a multi-replica deployment needs a shared store.
- Submissions and idempotency outcomes emit one JSON audit line on stdout
  (`oracle.submission.accepted`/`.failed`/`.rejected`, `idempotency.*`) with no
  secrets or signed XDR.
- `GET /metrics` exposes Prometheus counters and latency histograms. Labels are
  route patterns (unmatched paths collapse to `unmatched`), status codes and
  methods only; labels are escaped and no addresses, keys, bodies or signed XDR
  are emitted. The endpoint is unauthenticated like `/health`; restrict it at
  the proxy if deployment topology is sensitive. Alerting is not configured.
- API keys can be rotated with a `*_PREVIOUS` value accepted during the window;
  both values are compared in constant time. Secrets still live in process
  environment; no secret manager, and rotation requires a restart/redeploy.
- Backend scoring v3 removes trivial grinding (raw counts, repeated governance
  writes, repeated invocations) and penalizes bursts/duplicates; the oracle
  remains the trust boundary and can submit any clampable value.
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
- Browser consumers now import `@stellar-identity/sdk/browser`, which exports
  the clients, converters, and types but not `KeypairSigner`. The app no longer
  bundles `sdk/dist/signer.js` or the local keypair-signing path; wallets sign
  through the existing `Signer` interface.
- A per-request nonce CSP is emitted by `app/src/proxy.ts`; the page renders
  dynamically so every inline and external script carries the nonce. Mainnet is
  refused unless `NEXT_PUBLIC_ALLOW_MAINNET=true`, and a wallet whose passphrase
  differs from the configured network is not handed to the SDK clients.
- Bundle inspection of `app/.next/static` found zero references to
  `sdk/dist/signer`, `node:crypto`, or bare `crypto` imports. The upstream
  `@stellar/stellar-sdk/contract` package still includes its own
  `KeypairSigner`/`basicNodeSigner` symbols, but no Node crypto module is
  bundled. Role-aware UI and browser E2E tests remain outstanding.

---

## 6. Dependency audit

`npm audit` was run in `sdk/`, `backend/`, and `app/` before and after the
dependency work. All advisories were resolved without `--force` and without
downgrading direct dependencies.

| Package | Before | After | Main changes |
|---|---|---|---|
| `sdk` | 4 (2 high, 2 critical) | 0 runtime; 19 moderate dev-only | Dev-only transitive bumps (`handlebars`, `js-yaml`, `cross-spawn`, `brace-expansion`); later `glob` via Jest 29 |
| `backend` | 14 (4 low, 2 moderate, 6 high, 2 critical) | 0 runtime; 18 moderate dev-only | Express `4.19.2` → `4.22.3`, transitive bumps |
| `app` | 12 (1 low, 1 moderate, 8 high, 2 critical) | 0 runtime; 18 moderate dev-only | Next.js `14.2.35` → `16.5.0`, React `18.3.1` → `19.3.1`, transitive bumps |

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

CI gates dependency drift:
[`.github/workflows/security.yml`](.github/workflows/security.yml) runs
`rustsec/audit-check` (the `cargo audit` advisory database check) and
`npm audit --audit-level=high` for `sdk`, `backend`, and `app` on lockfile
pushes, pull requests, and a weekly schedule. The workflow **is** on `origin/main`
and has run: the latest recorded run at `bc72c58` completed successfully (an
earlier run at `867783a` failed, then `bc72c58` granted `checks: write` and
passed).

There is no `dependency-review` gate. The GitHub Dependency Graph is disabled
for this repository, so the action exits with "Dependency review is not
supported on this repository". The inert job was removed on 2026-12-12. To
restore the gate, enable the graph under **Settings -> Code security and
analysis** and add a PR job that runs `actions/dependency-review-action`.
Until then, `cargo audit`, `npm audit` (including the runtime-only pass) and
gitleaks run on every push and pull request.

`cargo audit` 0.23.0 was run against `Cargo.lock`: 2 warnings and 2
vulnerabilities, all transitively from `soroban-env-host`, the native host/test
runtime that is **not** compiled into the `wasm32v1-none` contract artifacts.

**Update (2026-12-07):** two additional `serde_json 1.0.154` advisories
(`RUSTSEC-2026-0649`, `RUSTSEC-2026-0650`) were published on 2026-12-06 and made
the audit fail. `serde_json` is a build/host-only dependency of
`crate-git-revision`/`soroban-env-host`, not guest code. It was bumped to
`1.0.157` (a semver-compatible patch, not a breaking upgrade); `cargo audit` now
exits 0 with the same two documented ignores, and the 5-contract wasm build and
all 73 tests still pass. The lockfile now has 185 crates.

| Advisory | Crate | Path | Disposition |
|---|---|---|---|
| RUSTSEC-2026-0387 | `crypto-bigint 0.5.5` | `soroban-env-host → k256/p256 → elliptic-curve` | Accepted, documented ignore |
| RUSTSEC-2026-0620 | `curve25519-dalek 4.1.3` | `soroban-env-host → ed25519-dalek` | Accepted, documented ignore |

Both need semver-incompatible upgrades inside `soroban-env-host`; `soroban-sdk`
21.7.7 still pins `soroban-env-host =21.2.1`, and the next fix lands in a
breaking `soroban-sdk` major that changes the contract ABI and requires a
redeploy. The ignores live in [`.cargo/audit.toml`](.cargo/audit.toml) with
that rationale and must be re-checked on every SDK upgrade. The gate still
fails on any other advisory. Two unmaintained-crate warnings (`chrono`, `paste`)
are in the same host-only chain and do not fail the audit.

**Not covered:** container and OS packages remain out of scope.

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

## 7a. Re-review addendum (2026-12-07)

Reviewed commit `6c056e17c13e7d2cc6122d4dbe910275c8a4f924`. Independent re-run:
73 contract tests, 30 SDK (+1 skipped), 52 backend, 25 frontend — all green. The live admin was confirmed read-only on Horizon as **one signer,
weight 1, thresholds 0/0/0**.

New findings and the three fixes are recorded in
[`docs/audit.md`](docs/audit.md) §7. The most important additions to this
review are:

- The count-based signals are cheap to game (`tx_volume`, `governance`,
  `defi`), covering 55% of the score. See
  [`docs/scoring-model.md`](docs/scoring-model.md).
- `content_hash` is an unsalted SHA-256, enabling dictionary confirmation and
  cross-subject linkability. See
  [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md).
- Fixed: constant-time API-key comparison; expired credentials can be replaced
  by another whitelisted issuer; aggregator publishes admin/config events.

---

## 7b. Acceptance review addendum (2026-12-07)

Reviewed commit `fb1341f`. This pass re-ran every suite from a clean `npm ci`:
73 contract tests, 30 SDK (+1 skipped), 52 backend, 25 frontend, plus a
5-contract `wasm32v1-none` release build. GitHub Actions is green on `fb1341f`
for Contracts, SDK, Backend and Frontend; the security workflow did not trigger
because it is path-limited to lockfiles/workflow changes.

Changes made for open-source acceptance:

- Added [`SECURITY.md`](SECURITY.md) with supported versions, a private
  reporting channel, scope, and explicit non-claims.
- Added `rust-toolchain.toml`, `.nvmrc`, and `engines`/`license`/`repository`
  metadata so a clean checkout is reproducible.
- Fixed the two new `serde_json` advisories without a breaking upgrade (see
  section 6).
- Declared `TESTNET_DEPLOYMENT_EVIDENCE.md` canonical and added a read-only
  2026-12-07 re-check: the four contract IDs exist, their creator is the
documented admin, three deploy transactions are `successful: true`, and the
  admin is **still one key with thresholds 0/0/0**.

Nothing was deployed, no key was rotated, no deployed state was changed, and
nothing was pushed. The full acceptance verdict and feature-to-evidence matrix
are in [`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md).

---

**History note (gitleaks):** the initial commit included `app/.next/` build
manifests containing generated Next.js `previewModeSigningKey`,
`previewModeEncryptionKey` and `encryptionKey` values. They are build-time
artifacts, not operator credentials, and the directory is now ignored and
absent from the working tree. Removing them from history would require a
destructive rewrite, which is out of scope. **Do not reuse those values in any
deployment.** `.gitleaks.toml` scopes an allowlist to `app/.next/` and the two
public Testnet evidence files (64-hex transaction hashes); it does not allow
source or configuration files.

---

## 7c. Hardening addendum (2026-12-11)

Reviewed `main` at `120b57c` (contracts ABI v3, backend alerting and shared
idempotency, CI fixes). All suites were re-run from the current checkout:
91 contract tests (3 ignored gas benchmarks), 33 SDK (+1 skipped Testnet),
80 backend across 10 suites, and 31 frontend across 6 suites. Formatting,
clippy, builds and the reproducible WASM manifest pass; GitHub Actions is green
on `main` for Contracts and Security audits.

Changes in this pass:

- Reputation contract v3 adds oracle provenance and a dispute window with
  challenge/resolve; 18 v3 tests (14 added with the ABI, 4 adversarial tests in
  this pass) cover provenance auth, window boundaries, freeze scope,
  clear-on-resolve, unavailable operators and unauthenticated challengers.
- SDK now exposes the v3 surface (`setOracleProvenance`, `oracleProvenance`,
  `setDisputeWindow`, `disputeWindow`, `challenge`, `resolveDispute`,
  `isDisputed`, `dispute`) with converters and tests.
- Backend adds de-duplicated alert hooks and an atomic Redis idempotency store.
- New operational documents: [`docs/oracle-operators.md`](docs/oracle-operators.md),
  [`docs/incident-response.md`](docs/incident-response.md) and
  [`docs/ttl-keeper.md`](docs/ttl-keeper.md).
- A read-only `/v1` protocol API (`backend/src/protocol-api.js`) exposes
  identity, credential status, reputation, dispute and oracle state. It cannot
  write, only simulates reads, validates addresses, bounds pagination and is
  covered by the process-wide rate limiter. It is unauthenticated because the
  underlying contract state is public; the residual risk is address
  enumeration, so run the shared Redis limiter and do not add PII to responses.
- A TTL keeper (`backend/src/ttl-keeper.js`, CLI `npm run keeper`) simulates
  each read to obtain its ledger-key footprint and submits sequential signed
  `extendFootprintTtl` transactions for every indexed subject and credential so
  entries do not archive. Unit tested and live-rehearsed on Deployment 4
  (11/11 probes SUCCESS, 15 entries extended); it still needs an
  operator-maintained index, scheduling and an archival/restore drill.

These do not close the P0/P1 blockers: no independent audit, the live admin is
still a single key, the live quorum still includes the admin address, no
scheduled TTL keeper run or archival/restore drill exists (an extension
rehearsal was run on Deployment 4), and no alert receiver or on-call rotation
is configured.

---

## 8. Outstanding security issues

Ordered by priority:

1. **No independent security audit** (blocking for Mainnet).
2. **Live admin is a single key**; the staged 2-of-3 migration and the on-chain
   timelock are implemented but neither is applied. The timelock is not
   deployed, and three live contracts need a redeploy before handover.
3. **Oracle decentralization incomplete**: both live quorum operators are run
   by this project. Source ABI v3 adds provenance and a dispute window, but the
   deployed bytecode predates them and provenance is attestation, not proof.
4. **No contract upgrade/migration strategy.**
5. **Shared state needs operational Redis.** The rate-limit and idempotency
   store interfaces and Redis backends exist, but a scaled deployment must run
   Redis and set `RATE_LIMIT_STORE=redis` and `IDEMPOTENCY_STORE=redis`;
   `TRUST_PROXY` must be configured for the real
   proxy topology (it defaults to trusting nothing).
6. **Backend has idempotency and structured audit logs; metrics, alerting and a
   secret manager are still absent.**
7. **Frontend hardening gaps**: role-aware UI and browser E2E tests remain.
   The nonce CSP and explicit Testnet/Mainnet guard are implemented.
8. **`contracts/shared` is dead code**; wire it in or remove it.
9. **`cargo audit` has two documented ignores** in `soroban-env-host`'s
   native-only dependency tree; they are not in the wasm artifacts, and the
   gate fails on any other advisory.

---

## 9. Recommended next steps

1. Commission an independent audit of contracts, oracle trust, and admin flows.
2. Execute the staged 2-of-3 migration against the live admin, then deploy the
   timelock controller and follow the handover/redeploy plan.
3. Add independent oracle operators, provenance, and a dispute window.
4. Define and test an upgrade/migration process.
5. Harden backend operations: run Redis for the shared rate limit store,
   configure trusted proxies, and add idempotency keys, structured audit logs,
   metrics, and a secret manager.
6. Add role-aware UI and browser E2E coverage to the frontend.
