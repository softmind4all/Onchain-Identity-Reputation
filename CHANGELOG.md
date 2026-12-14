# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Contract ABI
versions are tracked separately in `contracts/*/src/lib.rs`; a repository
release does not imply a redeploy.

## [Unreleased]

### Added — 2026-12-14 acceptance pass

- Selective disclosure (`oir.sd.v1` Merkle claim commitments, `oir.pres.v1`
  presentations, `oir.chal.v1` challenges, SEP-53 holder signatures, single-use
  challenge store, requirement evaluation, on-chain resolver) in
  `sdk/src/disclosure.ts`, with browser and CLI Testnet evidence
  ([`SELECTIVE_DISCLOSURE_EVIDENCE.md`](SELECTIVE_DISCLOSURE_EVIDENCE.md)).
- Reputation ABI v4: oracle evidence hash/URI and monotonic nonce replay
  protection, duplicate evidence rejection, score history, credential-registry
  binding/cap, dispute correction records; credential ABI v2 renewal, issuer
  suspension/resume and `credential_types` getter; soulbound recovery drill.
- SDK `getTransactionStatus`, `discoverCredentialTypes`, `getAddressHistory`
  with tested bounded event lookback (default 10,000 ledgers; observed SDF
  Testnet limit), `verifySep53Signature`, and browser exports.
- External lending gateway `examples/lending-credit/web` (Freighter connect,
  SEP-53 login, on-chain eligibility, selective-disclosure verification) plus
  live Deployment 4 evidence and screenshots
  ([`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md)).
- Deployment 4 single-admin validation deployment and complete lifecycle
  evidence ([`IDENTITY_LIFECYCLE_EVIDENCE.md`](IDENTITY_LIFECYCLE_EVIDENCE.md)).
- Required acceptance docs: `IDENTITY_LIFECYCLE_EVIDENCE.md`,
  `ORACLE_INDEPENDENCE_REPORT.md`, `SELECTIVE_DISCLOSURE_EVIDENCE.md`,
  `SECURITY_REVIEW_PACKAGE.md`, `EXTERNAL_ECOSYSTEM_INTEGRATION.md`,
  `ACCEPTANCE_READINESS_REPORT.md`.
- SDK/UI dual-auth recovery: `Signer.signAuthEntry`, generic Soroban
  auth-entry signing, `SoulboundTokenClient.beginRecovery` with
  `newOwnerSigner`, and `prepareBeginRecovery` / `signBeginRecoveryAuth` /
  `submitBeginRecovery` handoff methods; app `FreighterSigner.signAuthEntry`
  and three-step recovery controls; verified with real Deployment 4
  all-in-one and handoff transactions (all SUCCESS, state restored).
- ESLint 10 flat configs for `app/` and `examples/lending-credit/web`; CI
  lint step, lending-web workflow job and example npm audit matrix entries.

### Fixed — 2026-12-14 acceptance pass

- Backend returns `issuer_suspended` rather than `valid` for suspended issuers.
- Event history/discovery lookback corrected to the observed RPC window and
  documented honestly; `credentialTypes` getter used when available.
- Fixed SDK/UI `beginRecovery` single-signer gap: new-owner Soroban auth-entry
  signing and the browser handoff now satisfy the contract's dual admin +
  new-owner authorization; the Testnet rehearsal exercised both paths and
  cancelled each request to preserve state.

### Added

- Versioned read-only protocol API under `/v1`: identity profiles, credential
  status (valid/expired/absent), issuer authorization, reputation with a
  weight-based explanation, dispute status, oracle registry with provenance,
  and deployment metadata. Stable error codes; legacy routes unchanged
  ([`docs/api.md`](docs/api.md), 20 tests).
- `examples/identity-verifier`: a standalone verifier app that imports only the
  built `@stellar-identity/sdk` package, with 10 tests including a check of the
  published client surface. Add `Examples` CI workflow.
- `docs/ECOSYSTEM_COVERAGE_AUDIT.md`, `docs/END_TO_END_VERIFICATION.md` and
  `docs/DEVELOPER_INTEGRATION_GUIDE.md` tracking requirement status, acceptance
  gates and external integration.
- Automated TTL keeper (`backend/src/ttl-keeper.js`, CLI `npm run keeper` from
  `backend/`): validates an operator-supplied subject/credential index and
  performs harmless reads against every configured contract with bounded
  concurrency, so indexed entries keep their TTL. Failures are collected and
  reported with a non-zero exit code. Unit tested (17 backend tests); not yet
  run against a live network.
- SDK support for reputation ABI v3: oracle provenance getters/setters,
  dispute-window configuration, `challenge`, `resolveDispute`, `isDisputed`
  and `dispute`, with typed converters and tests (33 SDK tests).
- Independent-oracle model and provenance process
  ([`docs/oracle-operators.md`](docs/oracle-operators.md)), incident-response
  runbook ([`docs/incident-response.md`](docs/incident-response.md)) and TTL
  keeper/recovery design ([`docs/ttl-keeper.md`](docs/ttl-keeper.md)).
- Adversarial contract coverage for unavailable operators, unauthenticated
  challengers, dispute scope and clear-on-resolve isolation (91 tests).
- Reputation contract ABI v3: admin-attested **oracle provenance** (operator
  name, record URL) and a **dispute window** with `challenge`,
  `resolve_dispute(clear_signals)` and `is_disputed`. A disputed subject scores
  0 and cannot receive new submissions until resolved. Covered by 14 new
  contract tests (87 total).
- Backend **alerting hooks**: `ALERT_WEBHOOK_URL` posts de-duplicated JSON on
  failed submissions, missing API-key configuration and pipeline errors; sink
  injection for tests. Delivery is best-effort and never fails the request.
- Backend **shared idempotency store**: `IDEMPOTENCY_STORE=redis` uses an atomic
  `SET NX PX` reservation so retries hitting different replicas cannot both
  submit on chain; the default remains in-process.
- Backend scoring v3: cost-weighted signal normalization with saturating
  curves, self-transfer/failed/duplicate exclusion, distinct governance-key and
  DeFi-venue counting, burst and duplicate-ratio penalties, age continuity, and
  a per-request breakdown/diagnostics payload. The five on-chain signal values
  and the contract ABI are unchanged.
- `GET /metrics` Prometheus endpoint with bounded route labels, request counters
  and latency histograms; no addresses, keys or bodies are recorded.
- API-key rotation window via `ORACLE_API_KEY_PREVIOUS` /
  `ADMIN_API_KEY_PREVIOUS`, compared in constant time.
- SDK `./commitment` subpath so browsers and tests can build salted commitments
  without importing the contract clients or the Stellar SDK.
- Frontend salted-commitment generation with the salt surfaced for off-chain
  storage.
- Cross-contract conformance test pinning the revocation semantics: credential
  state changes immediately, while the oracle-fed score changes on the next
  submission.
- Coverage thresholds for the SDK, backend and frontend, enforced in CI.
- Security workflow now runs on every push and pull request (not only lockfile
  changes), plus `gitleaks` history scanning and `dependency-review`.
- Read-only `scripts/verify-testnet-evidence.sh` and
  `scripts/check-admin-posture.sh`.
- `Makefile` with `make verify`, `make evidence` and `make admin`.
- `CHANGELOG.md`, `CODEOWNERS`, roadmap and release process.
- Scoped `.gitleaks.toml` allowlist for public Testnet hashes and generated
  `app/.next/` build artifacts, with a documented rotation warning.
- Deterministic WASM builds with `--locked`, an exact Rust pin, path remapping
  of the checkout, registry and sysroot, and a published
  `contracts/wasm-manifest.json`; CI fails if the manifest is stale.
- Seeded property tests for score bounds, per-signal monotonicity and quorum
  non-increase.
- Contract gas baselines (CPU/memory) and a dependency-free backend load
  harness, documented in `docs/benchmarks.md`.

### Changed

- Clarified that `reputation-score::version()` is an ABI version, not a
  deployment label; deployed bytecode must be identified by wasm hash.
- Backend signal normalization no longer counts raw transactions, repeated
  governance writes or repeated contract invocations; see
  `docs/scoring-model.md` section 8 for the new inputs and residual limits.

## [0.1.0] - 2026-12-07

### Added

- Four Soroban contracts: soulbound token, credential registry, reputation
  score and identity aggregator.
- TypeScript SDK with browser-safe entry point and salted credential
  commitments.
- Oracle backend with pagination, constant-time API-key auth, shared-store rate
  limiting, idempotency and an audit log.
- Next.js 16 frontend with CSP nonce and network guard.
- Testnet deployment evidence, security review, testing guide, production
  readiness and open-source acceptance report.
- `SECURITY.md`, pinned Rust/Node toolchains and package metadata.

[Unreleased]: https://github.com/softmind4all/Onchain-Identity-Reputation/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/softmind4all/Onchain-Identity-Reputation/releases/tag/v0.1.0
