# Stellar Onchain Identity & Reputation

A decentralized identity and reputation protocol built on [Stellar](https://stellar.org) using [Soroban](https://developers.stellar.org/docs/build/smart-contracts) smart contracts.

Soulbound tokens, verifiable credentials, and on-chain reputation combine into a portable identity layer for the Stellar ecosystem.

**Live demo (Testnet):** <https://onchain-identity-app.vercel.app> — wallet dashboard at `/`, public verification at `/verify`, public profile at `/profile/<address>`.

## The problem

A Stellar account is pseudonymous. It carries no portable proof that its holder
passed KYC, contributed to a project, or behaves in good faith. Every dApp that
needs such a signal today builds its own allow-list, its own credential format,
and its own reputation heuristic — none of which travel with the user. This
project provides a shared, composable layer: one soulbound identity anchor,
issuer-whitelisted credentials, and an oracle-fed reputation score that any
Stellar application can read through a single aggregator query. It is a
**Testnet prototype**, not a production identity provider; see
[`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md).

---

## Status

| Layer | State |
|---|---|
| Soroban contracts | Implemented, 123 tests passing (3 ignored gas benchmarks), clippy/fmt clean, reproducible WASM manifest. Recovery, credential renewal and issuer suspension are deployed in Deployment 3 and Deployment 4. Reputation ABI v4 (credential binding, correction records) is deployed in validation Deployment 4; live hosted Deployment 3 runs reputation ABI v3 (evidence/nonce/history/provenance/disputes). |
| TypeScript SDK | Implemented: simulation, signing, submission, confirmation, transaction status, typed parsing, salted and selective-disclosure commitments (`oir.sd.v1`), event discovery/history; browser entry point without keypair code; ESLint clean, 63 unit tests; opt-in Testnet integration suite not run in the last pass |
| Oracle backend | Implemented: paginated Horizon pipeline, cost-weighted 5-signal scoring, API-key-gated writes (constant-time compare, rotation window), shared-store rate limiting, idempotent submissions, JSON audit log, Prometheus metrics, alerting hooks, evidence canonical JSON hashing; 133 tests |
| Next.js frontend | Next.js 16.5.0 / React 19, production build passes; ESLint 10; nonce CSP + network guard; salted-commitment generation; renewal/suspension/recovery controls (three-step dual-auth recovery begin); dispute challenge/resolve/resolve-with-correction controls; local tx status log; 53 unit tests + 4 Playwright browser tests |
| Developer examples | Three standalone SDK-only examples: identity verifier (10 tests), lending/credit policy (22 tests) and DAO/governance policy (15 tests), plus a browser lending gateway (`examples/lending-credit/web`) with Freighter/SEP-53/selective-disclosure flow, lint/typecheck/unit tests/production build, a mocked-Freighter Playwright E2E, and a real Freighter/Varial 5.54.0 extension run against Deployment 4 (connect, SEP-53, policy read, disclosure accepted) |
| Testnet | Deployment 3 is live for hosted services (credential/recovery ABI v2 and reputation ABI v3) with a 2-of-3 admin (project-held signers) and the timelock holding every contract admin. Deployment 4 is a fresh single-admin validation deployment from current source (reputation ABI v4) used for the complete live lifecycle and external lending evidence. See [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) |
| Public frontend | Live at <https://onchain-identity-app.vercel.app> (Vercel, Testnet): wallet dashboard at `/`, public verification at `/verify`, public profile at `/profile/<address>`. It serves Deployment 3 since 2026-12-14; the served HTML contains the four Deployment 3 contract IDs. The earlier Freighter run is in [`LIVE_TESTNET_VERIFICATION.md`](LIVE_TESTNET_VERIFICATION.md) |
| Public API | Live at <https://onchain-identity-oracle.onrender.com> (Render, Testnet, read-only): `/health`, `/metrics` and the `/v1` reads. It serves Deployment 3 since 2026-12-14; `/v1/contracts` returns the four Deployment 3 IDs. |
| Dependencies | Runtime tree (`npm audit --omit=dev`): **0 vulnerabilities**. Dev-only: moderate `glob` via Jest 29, no non-breaking fix; `--audit-level=high` gate passes. Two documented host-only Rust advisories. |
| Open-source acceptance | **Conditionally Ready** for review/contribution — [`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md) |
| Independent validation | **Not performed.** Oracle operators are both project-controlled (not independent); selective disclosure is a custom hash-based scheme, not ZK; no independent audit. |
| Mainnet | **Not deployed** |

### Documentation

| Document | Purpose |
|---|---|
| [`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md) | Complete lifecycle evidence: wallet, identity, credentials, renewal/expiry/suspension, recovery, reputation, history |
| [`ORACLE_INDEPENDENCE_REPORT.md`](ORACLE_INDEPENDENCE_REPORT.md) | Oracle authorization, quorum, replay/duplicate protection, disputes, independence limits |
| [`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md) | `oir.sd.v1` scheme, challenge/signature/replay evidence, cryptographic assumptions |
| [`SECURITY_REVIEW_PACKAGE.md`](SECURITY_REVIEW_PACKAGE.md) | Internal security review package, threat model, deployment info, test instructions, limitations |
| [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md) | External lending integration (CLI + browser), Freighter/SEP-53, live evidence |
| [`ACCEPTANCE_READINESS_REPORT.md`](ACCEPTANCE_READINESS_REPORT.md) | Objective-by-objective status matrix and honest remaining blockers |
| [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) | Contract IDs, WASM hashes, and transaction evidence (canonical) |
| [`FINAL_ACCEPTANCE_REPORT.md`](FINAL_ACCEPTANCE_REPORT.md) | Current status: what passed, what is blocked, and the captured evidence |
| [`DEPLOYMENT_GUIDE.md`](DEPLOYMENT_GUIDE.md) | End-to-end deployment path (Vercel frontend, Docker backend) |
| [`DEPLOYMENT_ARCHITECTURE.md`](DEPLOYMENT_ARCHITECTURE.md) | Components, hosting split, trust boundaries |
| [`DEPLOYMENT_READINESS_REPORT.md`](DEPLOYMENT_READINESS_REPORT.md) | Deployment audit, checks run, open blockers |
| [`ENVIRONMENT_VARIABLES_REFERENCE.md`](ENVIRONMENT_VARIABLES_REFERENCE.md) | Every variable, its scope and its safety rule |
| [`VERCEL_DEPLOYMENT.md`](VERCEL_DEPLOYMENT.md) | Vercel project settings and variables |
| [`BACKEND_DEPLOYMENT.md`](BACKEND_DEPLOYMENT.md) | Backend image, Render Blueprint, production rules |
| [`PRODUCTION_OPERATIONS.md`](PRODUCTION_OPERATIONS.md) | Health checks, monitoring, keys, routine tasks |
| [`ROLLBACK_GUIDE.md`](ROLLBACK_GUIDE.md) | Frontend, backend and contract rollback |
| [`LIVE_TESTNET_VERIFICATION.md`](LIVE_TESTNET_VERIFICATION.md) | Public deployment evidence record |
| [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) | Threat model, findings, dependency audit, residual risks |
| [`TESTING.md`](TESTING.md) | How to run every suite and what the results mean |
| [`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md) | Acceptance verdict, gap audit, feature-to-evidence matrix |
| [`CHANGELOG.md`](CHANGELOG.md) | Released and unreleased changes |
| [`docs/roadmap.md`](docs/roadmap.md) | Shipped, next, and externally blocked work |
| [`docs/release-process.md`](docs/release-process.md) | Versioning, tagging and deployment separation |
| [`docs/benchmarks.md`](docs/benchmarks.md) | Reproducible WASM hashes and gas/HTTP baselines |
| [`SECURITY.md`](SECURITY.md) | Supported versions, private vulnerability reporting, scope |
| [`docs/security-audit-package.md`](docs/security-audit-package.md) | Audit scope, baseline, reproduction commands and known limits |
| [`docs/identity-recovery.md`](docs/identity-recovery.md) | Recovery model in source and the deploy checklist |
| [`docs/credential-lifecycle.md`](docs/credential-lifecycle.md) | Renewal and issuer suspension in source |
| [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md) | Go/no-go assessment and blocking items |
| [`docs/audit.md`](docs/audit.md) | Original engineering audit |
| [`docs/architecture.md`](docs/architecture.md) | Architecture and data flow |
| [`docs/scoring-model.md`](docs/scoring-model.md) | Verified formula, per-signal gameability, proposed model |
| [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md) | Privacy threats, linkability, selective disclosure |
| [`docs/oracle-operators.md`](docs/oracle-operators.md) | Independent oracle model, provenance and quorum failure modes |
| [`docs/incident-response.md`](docs/incident-response.md) | Alert severities, key compromise, Redis outage and recovery |
| [`docs/ttl-keeper.md`](docs/ttl-keeper.md) | TTL policy, keeper usage (`npm run keeper`) and manual restore procedure |
| [`docs/api.md`](docs/api.md) | Versioned read API, error codes and response shapes |
| [`docs/DEVELOPER_INTEGRATION_GUIDE.md`](docs/DEVELOPER_INTEGRATION_GUIDE.md) | Integrate identity, credentials and reputation from an external app |
| [`docs/ECOSYSTEM_COVERAGE_AUDIT.md`](docs/ECOSYSTEM_COVERAGE_AUDIT.md) | Requirement-by-requirement status of the ecosystem program |
| [`docs/END_TO_END_VERIFICATION.md`](docs/END_TO_END_VERIFICATION.md) | Acceptance-gate evidence and remaining blockers |

---

## What It Does

| Layer | Contract | Purpose |
|---|---|---|
| Identity anchor | `soulbound-token` | Non-transferable token bound to one address |
| Credentials | `credential-registry` | Issue, verify, and revoke W3C-style credentials |
| Reputation | `reputation-score` | Weighted score [0–1000] from 5 oracle signals |
| Aggregation | `identity-aggregator` | One query returns token status + credentials + score |
| Governance | `timelock-controller` | Delays and queues admin calls; intended admin of the above |

### Identity → reputation workflow

1. Admin mints a soulbound token to a subject.
2. A whitelisted issuer issues a typed credential (32-byte content hash).
3. A whitelisted oracle submits five normalized signals.
4. The aggregator cross-calls all three contracts and returns a profile.
5. Issuer/admin can revoke a credential; admin can revoke a token.

---

## Live Testnet Deployment

| Contract | Contract ID |
|---|---|
| soulbound-token | `CAFPJ3L23BCNMZNA34K6YJDT5Y7DND5K3ZSMXTHRIS4LO77OLOXS7H2T` |
| credential-registry | `CCKLYDJPO6Q5B4SNPDPIF7ON3ZDUUBAEF3STQ6RE5IZMDFZMKEUM2OAG` |
| reputation-score (v3, quorum) | `CDPEJ4PEGXZVPTCPTBLKDYWLOGKQFA4VJFG5NGXQML6WYUMS7XGGGDWW` |
| identity-aggregator | `CBYLHODKGQ7GZMHGGSVKXVRG2C5V7P6L4QXMGZOF2UIY22KUGWJVMCJB` |
| timelock-controller | `CDDQPJV5Q6J6VQLUCXHHEOOOUAB34DL55T3SOBVUXEKNKZZRJPCC4YLN` |

These are the 2026-12-14 Deployment 3 IDs. The admin is a 2-of-3 account
(`GBRHEIC…236W`, master key disabled, thresholds 2/2/2). Every contract admin
is the timelock, with a 24-hour delay. A read of the reference subject in that
deployment returns:

```json
{
  "hasSoulbound": false,
  "reputationScore": 310,
  "credentialCount": 0
}
```

The score is the median of two project-run oracle submissions: tx volume 40,
credentials 30, governance 20, account age 50, DeFi 10. Earlier deployments and
their values are kept in the deployment evidence file as history.

The live Vercel site and Render API serve Deployment 3 since 2026-12-14. The
environment switch and the read-back are in
[`docs/evidence/production-env-switch-2026-12-14.txt`](docs/evidence/production-env-switch-2026-12-14.txt).

**Deployment 4** (2026-12-14) is a separate validation deployment from the
current source with a single admin (`GA6IVK…XYX`), used for the complete
lifecycle and external lending evidence. It is **not** governance-equivalent to
Deployment 3 and the hosted services do not point at it. Details and hashes are
in [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md) and
[`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md).

Scores are oracle-fed and are not recomputed automatically on credential
revocation or issuer suspension. The oracle must submit updated signals; with
the credential registry bound, the next submission caps the credential signal by
active credentials. Both oracles remain project-operated; independence is not
claimed.

---

## Repository Structure

```
contracts/
  soulbound-token/        Non-transferable identity token
  credential-registry/    Credential issuance, verification, revocation
  reputation-score/       Oracle-fed weighted scoring
  identity-aggregator/    Cross-contract profile query
  timelock-controller/    Delayed admin execution (holds every contract admin)
  shared/                 Reserved shared constants (currently unused)
sdk/                      TypeScript SDK (@stellar-identity/sdk)
backend/                  Oracle REST service
app/                      Next.js reference frontend
examples/                 Standalone SDK-only integrations (verifier, lending, DAO)
docs/                     Architecture, audit, Testnet evidence
```

---

## Quick Start

### Prerequisites

- Node.js **20.9+** (Next.js 16 requirement) and npm; `.nvmrc` pins 22 for CI parity
- Rust 1.100.1 — `rust-toolchain.toml` pins the exact release and installs `rustfmt`, `clippy` and the wasm targets automatically
- Stellar CLI 30.x (needed for `stellar contract build` and deployment)

```bash
# rust-toolchain.toml handles the components and targets; these are equivalent
rustup target add wasm32-unknown-unknown wasm32v1-none
rustup component add rustfmt clippy
cargo install --locked stellar-cli   # or download a release
```

One command runs the whole local gate:

```bash
make install   # npm ci in sdk/, backend/, app/
make verify    # contracts + SDK + backend + frontend, as CI runs them
make evidence  # read-only re-check of the recorded Testnet contracts
make admin     # read-only admin signer/threshold posture
make wasm-check # rebuild and compare against the published WASM manifest
make bench     # contract gas + backend load baselines
```

### Contracts

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
```

### SDK

```bash
cd sdk
npm ci
npm run lint
npm run build
npm test
```

### Backend

```bash
cd sdk && npm ci && npm run build && cd ../backend
npm ci
npm test
npm start            # listens on :3001
```

### Frontend

```bash
cd sdk && npm ci && npm run build && cd ../app
cp .env.example .env.local          # fill in deployed contract IDs
npm ci
npm test
npm run dev
```

---

## SDK

```ts
import {
  IdentityAggregatorClient,
  KeypairSigner,
} from "@stellar-identity/sdk";

const config = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount: "G...", // used for read-only simulations
  contracts: {
    soulboundToken: "C...",
    credentialRegistry: "C...",
    reputationScore: "C...",
    identityAggregator: "C...",
  },
};

const aggregator = new IdentityAggregatorClient(config);
const profile = await aggregator.profile("G...");
```

Writes take a signer: `KeypairSigner` for services, or the frontend's
`FreighterSigner` adapter. The SDK simulates, prepares, signs, submits, and
polls until confirmed; it throws on simulation, submission, or ledger failure.

Browsers should import the wallet-safe entry point:

```ts
import { IdentityAggregatorClient } from "@stellar-identity/sdk/browser";
```

`/browser` exports the clients, converters, and types but not `KeypairSigner`,
so keypair-signing code stays out of the browser bundle. The root entry point
remains the Node entry for services and scripts.

Issue credentials with a **salted, domain-separated commitment** rather than a
bare `SHA-256(document)`, so a predictable document cannot be confirmed by
hashing candidates on chain:

```ts
import { buildCredentialCommitment } from "@stellar-identity/sdk";

const { commitment, salt } = await buildCredentialCommitment({
  issuer, subject, credentialType, expiresAt,
  document: canonicalDocumentBytes, // keep `salt` with the off-chain document
});
await credentials.issue(signer, issuer, subject, credentialType, commitment, expiresAt);
```

See [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md) for the
exact `oir.v1` preimage and why the salt must never go on chain.

The Testnet integration test is skipped unless `STELLAR_IDENTITY_E2E=1`:

```bash
cd sdk
STELLAR_IDENTITY_E2E=1 \
E2E_INITIALIZE=0 \
STELLAR_ADMIN_SECRET=... \
SOULBOUND_CONTRACT=... \
CREDENTIAL_CONTRACT=... \
REPUTATION_CONTRACT=... \
AGGREGATOR_CONTRACT=... \
npm test -- --runInBand src/__tests__/testnet.integration.test.ts
```

---

## Backend API

| Method | Path | Auth |
|---|---|---|
| GET | `/health` | none |
| GET | `/metrics` | none (Prometheus text; no request data) |
| GET | `/signals/:address` | none |
| POST | `/signals/:address` | `x-api-key: $ORACLE_API_KEY` |
| POST | `/issuers` | `x-api-key: $ADMIN_API_KEY` |
| DELETE | `/issuers/:address` | `x-api-key: $ADMIN_API_KEY` |
| POST | `/oracles` | `x-api-key: $ADMIN_API_KEY` |
| DELETE | `/oracles/:address` | `x-api-key: $ADMIN_API_KEY` |

Oracle submission signs with `ORACLE_SECRET`; issuer/oracle management signs
with `ADMIN_SECRET`. Never put either secret in the frontend.

`POST /signals/:address` accepts an optional **`Idempotency-Key`** header. A
completed request is replayed for `IDEMPOTENCY_TTL_MS` (default 5 minutes) with
`Idempotent-Replayed: true`; the same key while in flight returns **409**; a 5xx
is not cached so it can be retried. Requests without the header behave as
before. The default store is in-process; set `IDEMPOTENCY_STORE=redis` so
replicas share one reservation and two concurrent retries cannot both submit.

Operational failures (a failed on-chain submission, an unconfigured API key, a
pipeline error) can be pushed to `ALERT_WEBHOOK_URL` as JSON. Alerts are
de-duplicated and delivery is best-effort; they never fail the request.

API keys can be rotated without downtime: set the new value in `ORACLE_API_KEY`
(or `ADMIN_API_KEY`) and keep the old one in `ORACLE_API_KEY_PREVIOUS` for the
rotation window, then remove it. Both comparisons are constant-time.

`GET /metrics` exposes Prometheus counters and request-duration histograms
(bounded route labels, status codes, no addresses, keys or bodies).

Each submission emits one JSON audit line on stdout (`oracle.submission.accepted`
/ `.failed` / `.rejected`, plus `idempotency.*`). Records carry a timestamp,
`x-request-id` (or a generated UUID), address, transaction hash/ledger, duration
and error message. No API key, secret, or signed XDR is logged.

Every route except `/health` is rate limited per client IP with a fixed window:

| Variable | Default | Meaning |
|---|---|---|
| `RATE_LIMIT_WINDOW_MS` | `60000` | Window length in milliseconds |
| `RATE_LIMIT_MAX` | `120` | Requests per window per client |
| `RATE_LIMIT_STORE` | `memory` | `memory` (per process) or `redis` (shared) |
| `REDIS_URL` | — | Required when `RATE_LIMIT_STORE=redis` or `IDEMPOTENCY_STORE=redis` |
| `IDEMPOTENCY_STORE` | `memory` | `memory` (per process) or `redis` (shared) |
| `ALERT_WEBHOOK_URL` | — | Optional JSON webhook for operational alerts |
| `IDEMPOTENCY_TTL_MS` | `300000` | How long a completed response is replayed |
| `TRUST_PROXY` | `false` | Trusted proxies: hop count, `loopback`, or CIDR list |

Over-quota requests return **HTTP 429** with `Retry-After`. Run more than one
replica with `RATE_LIMIT_STORE=redis` so they share one budget; startup fails if
Redis is unreachable rather than silently enforcing per-instance quotas.
`TRUST_PROXY` is off by default, so `X-Forwarded-For` cannot be spoofed to evade
the limiter. Set it to the exact hops you operate (for example
`TRUST_PROXY=loopback` or `TRUST_PROXY=10.0.0.0/8,172.16.0.0/12`). See
[`SECURITY_REVIEW.md`](SECURITY_REVIEW.md).

Other backend variables: `HORIZON_URL`, `HORIZON_TIMEOUT_MS`, `HORIZON_RETRIES`,
`SOROBAN_RPC_URL`, `NETWORK_PASSPHRASE`, `STELLAR_SOURCE_ACCOUNT`, and the four
contract ID variables (`SOULBOUND_CONTRACT`, `CREDENTIAL_CONTRACT`,
`REPUTATION_CONTRACT`, `AGGREGATOR_CONTRACT`).

---

## Scoring Model

Five normalized signals, each [0, 100], produced by the oracle backend:

| Signal | Weight | Backend input (v3) |
|---|---|---|
| Credential count | 30% | Active credentials, saturating at `100·x/(x+20)` |
| Transaction volume | 25% | Non-self XLM value moved + fees, saturating at 250 XLM |
| Account age | 15% | Age up to 730 days, scaled by activity continuity |
| Governance votes | 15% | *Distinct* `gov`/`vote` data keys, saturating at 10 |
| DeFi interactions | 15% | *Distinct* contracts/venues, saturating at 20 |

```text
score = min(Σ(signal × weight) / 100, 1000)
```

All activity signals use the saturating curve `100·x/(x+k)`, so marginal
activity earns less. Failed transactions, duplicate hashes and self-transfers
are excluded; a burst (>50 tx in one hour) or a duplicate ratio above 25%
applies a penalty to the activity components. Every `GET /signals/:address`
response carries a `breakdown` (raw input, formula, resulting score) and
`diagnostics` (what was excluded and why), so a score can be explained rather
than trusted. Only the five numeric signals are submitted on chain.

Signals are clamped on-chain. Governance is a documented `manage_data` prefix
proxy, not a canonical governance index; the v3 change only makes it cost more
to fake (distinct keys, not repeated writes). It is still not sybil-resistant
without independent evidence. See [`docs/scoring-model.md`](docs/scoring-model.md) §8.

Scoring v2 (source) adds **signal-age expiry**: a submission older than
`max_signal_age` (default 7 days, admin-settable) is ignored by the median, so a
score cannot stay authoritative on stale oracle data. `score`, `signals`, and
`submission_count` all use fresh submissions only. See
[`docs/scoring-model.md`](docs/scoring-model.md) §7.

Contract ABI v3 adds **oracle provenance** and a **dispute window**. The admin
can attach an operator name and record URL to each authorized oracle; this is
an attestation, not proof of independent ownership. After a submission, any
account can `challenge` the subject within `dispute_window` (default 1 hour).
While a dispute is open the score is 0 and new submissions are rejected; the
admin resolves it with `resolve_dispute(subject, clear_signals)`. A dispute is
a circuit breaker, not a finding of fraud. Provenance and disputes are stored
on chain beside the existing score state; no redeploy is implied by this
repository change.

---

## Security Model

- Admin/oracle/issuer actions require Soroban authorization.
- `initialize` requires admin auth; deploy and initialize atomically.
- Soulbound tokens cannot be transferred; `transfer` always reverts.
- Credentials require whitelisted, non-suspended issuers, 32-byte content
  hashes, type ≤ 64 bytes, and a future expiry (or zero for no expiry).
  Self-issued credentials are rejected; suspension makes credentials verify
  false and excludes them from active count until resumed; renewal is
  original-issuer-only.
- Soulbound recovery is delayed (1 h–365 d, default 7 d) and requires admin +
  new-owner auth on begin, old-owner/admin cancel, admin completion. The SDK
  supports both signers (`beginRecovery(..., newOwnerSigner)`) and a
  prepare/sign/submit handoff (`prepareBeginRecovery`,
  `signBeginRecoveryAuth`, `submitBeginRecovery`) is wired into the app via
  Freighter `signAuthEntry`; see
  [`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md). On
  Deployment 3 the admin is the timelock contract, so admin recovery calls there
  must be scheduled through the timelock.
- Selective disclosure (`oir.sd.v1`) is hash-based, **not zero-knowledge**;
  disclosed values and credential metadata are revealed, and the scheme has not
  been independently reviewed. See [`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md).
- An active credential can only be replaced by its original issuer; an expired
  one may be replaced by any whitelisted issuer so the type is never blocked.
- TTL is bumped on state access; the SDK reports restore-required states.
- Oracle signals are clamped; once quorum is enabled, the score is the median
  across oracles, so one oracle cannot set the score alone. This only helps if
  the oracle keys are independently operated: the current live quorum is two
  keys run by this project, one of which is the admin.
- Admin and configuration changes emit events; the backend compares API keys in
  constant time.

Known residual risks are listed in [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md),
[`docs/audit.md`](docs/audit.md) and [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md).
The project has **not** had an independent security audit and is **not**
Mainnet-ready. See [`docs/scoring-model.md`](docs/scoring-model.md) for why the
current signals are gameable and [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md)
for what the ledger leaks.

---

## Roadmap

- [x] Contract implementation with authorization, TTL, and tests
- [x] SDK simulation, signing, submission, and confirmation
- [x] Oracle service with Horizon pipeline and authenticated writes
- [x] Freighter frontend with profile, issuance, and verification
- [x] Testnet deployment and end-to-end workflow
- [ ] Independent security audit
- [x] Multi-oracle quorum/median
- [x] Multisig admin runbook and scripts
- [x] Backend rate limiting with 429 tests
- [x] Dependency audit and Next.js 16 / React 19 upgrade
- [x] Live admin migration tooling: staged 2-of-3 with a timelock window
- [x] `cargo audit` and `npm audit --audit-level=high` CI gates
- [x] Browser-only SDK entry point
- [x] Apply 2-of-3 admin + timelock on Deployment 3 (2026-12-14; signer custody still project-held)
- [x] Salted, domain-separated credential commitments (`oir.v1`) and hash-based selective disclosure (`oir.sd.v1`)
- [x] Backend cost-weighted signals and evidence canonical hashing
- [ ] Independent oracle operators with separate custody
- [x] SDK dual-auth recovery signing and browser handoff controls (SDK/API Testnet rehearsal 2026-12-14); real Freighter extension lending flow verified on D4 (connect/SEP-53/disclosure), main-app recovery/dispute UI extension automation still open
- [ ] Standardized or ZK selective-disclosure proof format with external cryptographic review
- [ ] Independent security audit
- [ ] Mainnet deployment (only after the above)

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), [TESTING.md](TESTING.md),
[docs/architecture.md](docs/architecture.md), and
[SECURITY_REVIEW.md](SECURITY_REVIEW.md).

## License

MIT — see [LICENSE](LICENSE).
