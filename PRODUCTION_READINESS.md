# Production Readiness Assessment

**Assessment date:** 2026-12-04 (re-verified 2026-12-11 on `120b57c`)
**Verdict: NOT PRODUCTION-READY. Do not deploy to Mainnet.**

Open-source acceptance is assessed separately: **Conditionally Ready** for public
review and contribution. See
[`OPEN_SOURCE_ACCEPTANCE_REPORT.md`](OPEN_SOURCE_ACCEPTANCE_REPORT.md).

The protocol is functional and verified on Stellar Testnet. It is suitable for a
reviewed Testnet pilot, not for Mainnet value. This assessment is deliberately
conservative: the remaining blockers are architectural and governance-related,
not fixable by more unit tests.

No Mainnet deployment has been performed. The existing Testnet contracts are
preserved as deployed.

### Hardening pass (2026-12-11)

- **Implemented:** reputation ABI v3 dispute window and oracle provenance in
  source, with SDK v3 methods; backend alert hooks and a shared Redis
  idempotency store; adversarial quorum/dispute tests.
- **Tested locally:** 91 contract tests, 33 SDK tests (+1 skipped Testnet),
  80 backend tests, 31 frontend tests, clippy/fmt, SDK lint/build, Next build,
  reproducible 5-contract WASM manifest and high-severity npm audits.
- **Deployed:** none of the ABI v3 changes. Live contracts remain at the
  2026-12-03 bytecode, whose reputation build predates provenance/disputes.
- **Independently verified:** nothing. No external audit, no independent
  operator, no Testnet dispute rehearsal.

---

## 1. Scorecard

| Area | State | Gate to production |
|---|---|---|
| Contracts | Implemented; **91** tests (3 ignored); clippy/fmt clean; WASM builds including timelock | Independent audit, upgrade/migration plan |
| SDK | Implemented; 33 tests; lint/build clean; browser entry without keypair code; salted commitments; dedicated `./commitment` subpath | Published package review |
| Oracle backend | Implemented; **80** tests; shared-store rate limiting, idempotency + `TRUST_PROXY`; authenticated, constant-time key checks with rotation window; alert webhook hooks; JSON audit log; Prometheus `/metrics` | Run Redis, configure alert receiver, secret manager |
| Frontend | Implemented; **31** tests; nonce CSP; Testnet/Mainnet guard; salted-commitment generation; production build passes | Role-aware UI, real-extension E2E |
| Reputation model | Formula verified; median/quorum tested; backend v3 cost-weights value, deduplicates venues/keys and penalizes bursts | **Canonical governance signal and economic decay still missing**; the oracle remains the trust boundary. See `docs/scoring-model.md` §8 |
| Privacy | Salted, domain-separated commitments implemented in the SDK and surfaced in the issuance UI | Public-policy review; see `docs/privacy-threat-model.md` |
| Testnet | Deployed and exercised end to end | Re-run E2E against final artifacts |
| Dependencies | 0 runtime npm vulnerabilities; dev-only moderate `glob` via Jest; two documented host-only Rust advisories; `serde_json` advisories patched | Dev-dependency refresh; keep high-severity gate green |
| Admin controls | Staged 2-of-3 migration; on-chain timelock controller implemented and tested | Apply both to the live admin; redeploy/hand over the three fixed-admin contracts |
| Oracle decentralization | Median/quorum, admin-attested provenance and a dispute circuit breaker implemented (ABI v3); live 2-of-2 still includes the admin address | Independent operators, provenance published, disputes exercised on Testnet |
| Independent audit | **Not performed** | Mandatory before Mainnet |
| Monitoring / incident response | Prometheus `/metrics`, de-duplicated alert webhooks and an incident runbook exist; no receiver or on-call rotation is configured | Wire alerts to a real receiver, staff on-call, rehearse the runbook |

---

## 2. What is verified

> **Count note (2026-12-13):** the counts in this section are from the
> 2026-12-11 pass. Current local counts are SDK 37 passed (+1 skipped),
> backend 120 passed and frontend 38 passed. Contract counts were not re-run:
> this workspace has no Rust toolchain. See
> [`IMPLEMENTATION_COMPLETION_REPORT.md`](IMPLEMENTATION_COMPLETION_REPORT.md).

- **Contracts:** `cargo fmt --check`, `cargo clippy -- -D warnings`, and
  `cargo test --workspace` (**91** tests, 3 ignored gas benchmarks) pass;
  optimized `wasm32v1-none` builds succeed for all five contracts, including
  the timelock controller.
- **SDK:** TypeScript build, ESLint, and 30 unit tests pass; the Testnet
  integration test is gated and skippable.
- **Backend:** 80 tests pass, covering scoring v3 (cost weighting,
  distinctness, self-transfer/duplicate/burst controls), quota enforcement,
  HTTP 429, window reset, a shared store across app instances,
  whitelist/invalid `TRUST_PROXY` values, constant-time API-key rotation, and
  Redis key/expiry behavior with an injected client. Writes require API keys and
  confirm on chain.
- **Frontend:** 31 tests pass and the Next.js 16.5.0 production build succeeds
  under Turbopack. The build also type-checks the CSP proxy; the running server
  was checked for the CSP header and nonce coverage.
- **Dependencies:** `npm audit --omit=dev` reports 0 vulnerabilities in `sdk`,
  `backend`, and `app`; low-severity dev-only advisories remain in Jest. `serde_json` was bumped to 1.0.157 to clear two new advisories. `cargo audit` reports 2 advisories, both in the host-only
  `soroban-env-host` test runtime with no compatible fix inside `soroban-sdk`
  21.x (accepted and documented in [`.cargo/audit.toml`](.cargo/audit.toml)).
- **Live workflow:** mint → issue → verify → submit signals → profile → revoke
  credential → revoke token, plus a 2-of-2 median quorum run, with transaction
  hashes recorded in
  [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md).

---

## 3. Blocking issues

### P0 — must be resolved before any Mainnet consideration

1. **Independent security audit** of the four identity contracts, the timelock
   controller, the oracle trust model, and admin flows. None has been performed.
2. **Admin key migration to multisig + timelock.** The live Testnet admin is a
   single key. The staged 2-of-3 migration
   ([`scripts/migrate-admin-to-multisig.sh`](scripts/migrate-admin-to-multisig.sh))
   and the on-chain timelock controller
   ([`contracts/timelock-controller`](contracts/timelock-controller)) are
   implemented but neither is applied. `reputation-score` can hand over in
   place; soulbound, credential and aggregator must be redeployed first because
   their live bytecode has no `transfer_admin`. See
   [`docs/timelock-controller.md`](docs/timelock-controller.md).
3. **Oracle decentralization.** The quorum is implemented, but both operators
   are run by this project. A compromised majority can move the median.
4. **Contract upgrade and migration strategy.** There is none; upgrades have
   meant redeploying and rotating aggregator references.
5. **Reputation model is gameable (partially addressed).** The backend now
   cost-weights value moved, deduplicates governance keys and DeFi venues,
   excludes self-transfers/failed/duplicate transactions, and penalizes bursts.
   Cheapest-grind signals no longer saturate from repeated writes. Still open:
   the governance signal is a `manage_data` heuristic rather than a canonical
   source, economic decay is not implemented, and the oracle can submit any
   clampable value. See [`docs/scoring-model.md`](docs/scoring-model.md) §8.
6. **Credential commitments are unsalted.** A predictable off-chain document
   can be confirmed by hashing candidates, and identical documents are
   linkable across subjects. Issuers must adopt a salted, domain-separated
   commitment. See [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md).
7. **TTL extension is short.** 100,000 ledgers (~5.8 days) can archive idle
   credentials/tokens; `credential_count` does not refresh each key it reads.
   A TTL keeper is implemented (`backend/src/ttl-keeper.js`, `npm run keeper`)
   using sequential signed `extendFootprintTtl` transactions, unit tested and
   live-rehearsed on Deployment 4 (11/11 SUCCESS); it still needs a maintained
   subject/credential index, a scheduled job and an archival/restore drill.
   Design notes and the manual restore procedure are in
   [`docs/ttl-keeper.md`](docs/ttl-keeper.md).

### P1 — required for a production service

5. **Backend operability:** run Redis for the shared rate limit and
   idempotency stores (`RATE_LIMIT_STORE=redis`, `IDEMPOTENCY_STORE=redis`) and
   configure `TRUST_PROXY`; wire the Prometheus `/metrics` endpoint into
   alerting and adopt a secret manager with rotation (in-app `*_PREVIOUS` key
   rotation is implemented). Alert webhook hooks, idempotency keys and a
   structured JSON audit log are implemented; receiver and on-call routing are
   operational work, not code.
6. **Read API exposure:** `/v1` reads are unauthenticated and each one is a
   Soroban simulation. Run the shared Redis limiter, put the API behind an edge
   cache for hot addresses, and decide whether public read access is intended
   before exposing it to the internet. See [`docs/api.md`](docs/api.md).
7. **Frontend hardening:** role-aware UI and browser E2E coverage. The nonce
   CSP, explicit Testnet/Mainnet guard, and browser-only SDK entry point are
   in place.
8. **Dependency audit gates:** `cargo audit` and `npm audit --audit-level=high`
   now run in [`.github/workflows/security.yml`](.github/workflows/security.yml);
   confirm the first run on the default branch is green.
9. **Load, gas, and WASM size budgets**, plus a sustained soak test.

### P2 — quality and maintainability

10. Remove or wire in the unused `contracts/shared` crate.
11. Add browser-level end-to-end tests; today Freighter is mocked.
12. Enforce coverage thresholds and add a release/versioning process.

---

## 4. Operational readiness checklist

| Item | Status |
|---|---|
| Reproducible build instructions | Yes — [`TESTING.md`](TESTING.md) |
| Automated tests for every layer | Yes (see counts above) |
| CI workflows defined | Yes; remote runs have passed on prior commits |
| Dependency audit clean | Yes (npm); Rust host-only advisories accepted and documented |
| Rate limiting | Yes; memory or Redis-backed shared store, explicit proxy trust |
| Request authentication | Yes; API-key gated writes |
| Secret management | No — environment variables only |
| Credential commitments salted | **No** — plain SHA-256 accepted by the contract |
| Score freshness | Partial — stale submissions are ignored in source v2 (default 7 days); no economic decay |
| Cost-weighted scoring | Yes — backend v3 (saturating curves, distinctness, burst/duplicate penalties) |
| Metrics | Partial — Prometheus text at `GET /metrics`; no alerting |
| Independent oracle operators | **No** — both live oracles are project-run |
| Constant-time API key comparison | Yes (fixed 2026-12-07) |
| Structured audit logging | Yes — JSON lines for submissions and idempotency |
| Metrics / alerting | Partial — `/metrics` counters and latency histograms; no alert rules |
| Alerting / on-call | No |
| Backup / disaster recovery | No — contract state is on chain; keys are the risk |
| Upgrade / rollback procedure | No |
| Incident response runbook | No |
| Independent audit | No |
| Mainnet deployment | Not performed and not authorized |

---

## 5. Deployment topology notes

- The backend can run as a single instance with in-memory stores, or as
  multiple instances with `RATE_LIMIT_STORE=redis` and
  `IDEMPOTENCY_STORE=redis` so replicas share one budget and one idempotency
  reservation. Startup fails if Redis is unreachable rather than silently using
  per-instance state.
- If placed behind a reverse proxy, set `TRUST_PROXY` to the exact hop count or
  CIDRs you operate; it defaults to trusting nothing so `X-Forwarded-For`
  cannot be spoofed. Setting `TRUST_PROXY=true` trusts every hop and is not
  recommended.
- The SDK and backend expect Soroban RPC and Horizon URLs plus contract IDs;
  the frontend uses `NEXT_PUBLIC_*` variables. See the README for the full
  variable list.
- The frontend must never hold `ORACLE_SECRET` or `ADMIN_SECRET`; signing is
  delegated to Freighter.

---

## 6. Go / no-go criteria for Mainnet

All of the following must be true:

- [ ] Independent audit completed; critical/high findings resolved or formally
      accepted with compensating controls.
- [ ] Live admin is a 2-of-3 (or stronger) multisig with a timelock.
- [ ] At least three independently operated oracles with documented provenance
      and a dispute window.
- [~] Reputation signals are cost-weighted and diminishing (backend v3).
      Still open: canonical governance source and economic decay, so cheap
      self-generated activity is reduced rather than eliminated.
- [x] Stale signals expire (source v2; default 7 days, admin-settable).
- [ ] Credential commitments are salted and domain-separated.
- [ ] Tested upgrade/migration and rollback procedure.
- [x] Backend: idempotency keys and structured audit logs.
- [~] Backend: Redis-backed shared rate limiting implemented and tested,
      trusted proxy config, `/metrics` exposed, in-app key rotation. Still open:
      alerts, secret manager, and a deployed Redis instance.
- [x] Frontend: nonce CSP and explicit Testnet/Mainnet guard.
- [ ] Frontend: role-aware UI and browser E2E coverage.
- [ ] `cargo audit` and `npm audit --audit-level=high` gates are green in CI.
- [ ] Load and soak tests meet agreed budgets.
- [ ] Incident response and key-compromise runbooks are rehearsed.
- [ ] A full Testnet rehearsal of the final artifacts passes end to end.

Until then, keep the project on Testnet. The Mainnet step remains explicitly out
of scope and unauthorized.
