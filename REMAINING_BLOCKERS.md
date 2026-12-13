# Remaining Blockers

**Date:** 2026-12-13
**Rule:** every item below needs an external account, a secret, a funded key, a
third party or your explicit authorization. Nothing here was performed
automatically. Nothing was pushed and no contract admin action was taken.

---

## B-01 — Public backend and Redis (Phase 1)

**Status:** blocked on Render account access and secrets.

The repository is ready:

- `backend/Dockerfile` builds successfully (`docker build -f backend/Dockerfile .`).
- `render.yaml` defines the web service and a private Redis-compatible store.
- Shared rate limiting and idempotency are wired through `REDIS_URL`.
- Read-only mode works with no signing secrets.
- `/health`, `/metrics`, all `/v1` reads and the 401 paths were tested in a
  local container.

**Exact remaining action:**

1. Open the Render dashboard, choose **New > Blueprint**, connect
   `softmind4all/Onchain-Identity-Reputation`, and apply `render.yaml`.
2. In the service environment, set these `sync: false` values:
   - `STELLAR_SOURCE_ACCOUNT` — a public Testnet account used for simulation
   - `ORACLE_SECRET` — only if oracle writes are wanted
   - `ADMIN_SECRET` — only if issuer/oracle admin writes are wanted
   - `KEEPER_SECRET` — only for the TTL keeper
   - `ALERT_WEBHOOK_URL` — optional
3. Keep `RATE_LIMIT_STORE=redis`, `IDEMPOTENCY_STORE=redis`, and
   `TRUST_PROXY=1` (one managed proxy hop).
4. Wait for the health check on `/health` to pass. Record the public URL.
5. Test over HTTPS: `/health`, `/metrics`, `/v1/identity/:address`,
   `/v1/reputation/:address`, `/v1/credentials/:address/:type`,
   `/v1/oracles`, `/v1/disputes/:address`; then `POST /signals` with no key
   (expect 401) and with a wrong key (expect 401).
6. Record the URL, responses and deployment logs in
   `LIVE_TESTNET_VERIFICATION.md`.

Do not put `ORACLE_SECRET`, `ADMIN_SECRET` or `KEEPER_SECRET` in Vercel. The
frontend needs no signing secret. The frontend does not currently call the
backend; adding that call needs a small code change and a `NEXT_PUBLIC_API_URL`.

---

## B-02 — Contracts match source (Phase 2)

**Status:** blocked on the Rust toolchain, Stellar CLI and a funded Testnet key.

The source is ahead of the deployed bytecode. The live contract fails
`version()`, `dispute()`, `dispute_window()`, `max_signal_age()` and
`oracle_provenance()` with `MissingValue`.

**Exact remaining action:**

1. Install Rust 1.100.1 (`rust-toolchain.toml`) and Stellar CLI 30.x.
2. Run:
   ```bash
   cargo fmt --all -- --check
   cargo clippy --workspace --all-targets -- -D warnings
   cargo test --workspace
   ./scripts/build-wasm.sh --check
   ```
3. Fund a **new** Testnet deployer with Friendbot. Do not reuse or expose the
   current admin secret in logs.
4. Deploy all five contracts, initialize atomically, add issuers and oracles,
   and point the aggregator at the new IDs.
5. Set `min_oracles = 2`, `max_signal_age` and `dispute_window` explicitly.
6. Run every public method, the aggregator, quorum, a dispute open/resolve and
   a stale-signal rejection on Testnet. Record tx hashes and Explorer links.
7. Update the four contract IDs in `app/.env`, backend/Render env, the SDK
   scripts, `TESTNET_DEPLOYMENT_EVIDENCE.md` and the docs.
8. **Preserve** the current IDs, WASM hashes and transaction history. Do not
   overwrite them.

Never deploy to Mainnet.

---

## B-03 — Independent oracle operators (Phase 5)

**Status:** blocked on third-party participation.

The live quorum is 2-of-2, both project-run, and one operator is the admin.
That is not independent decentralization.

**Exact remaining action:**

1. Recruit at least three operators with separate keys and real operational
   control.
2. Add each key with `add_oracle`; set `min_oracles = 2`.
3. Record provenance for each operator with `set_oracle_provenance` (name and
   public record URL).
4. Remove the admin address from the oracle set.
5. Publish the operator agreement and the provenance record.
6. Run the adversarial tests in the repository against the operator model.

Do not describe the system as independently decentralized until steps 1–4 are
verified on chain.

---

## B-04 — Admin multisig and timelock (Phase 6)

**Status:** blocked on signer keys and your explicit approval.

The scripts and timelock contract exist and are tested in source. The live
admin is still one signer with thresholds 0/0/0.

**Exact remaining action:**

1. Provide three distinct signer public keys and a funded current-admin
   identity.
2. Run the staged migration:
   ```bash
   ./scripts/migrate-admin-to-multisig.sh add-signers
   # wait TIMELOCK_SECONDS
   ./scripts/migrate-admin-to-multisig.sh finalize
   ./scripts/migrate-admin-to-multisig.sh verify
   ```
3. Replace the admin-address oracle **before** finalizing. After 2-of-3 is
   active, the single-key backend can no longer submit as that oracle.
4. Deploy and hand over the timelock with `migrate-to-timelock.sh`.
5. Record both stage hashes, the final signer set, thresholds and the timelock
   contract ID in the evidence record.

Do not finalize without a tested recovery path.

---

## B-05 — Real Freighter verification (Phase 3)

**Status:** blocked on a browser with the Freighter extension.

The adapter, wrong-network guard, timeout behavior and no-wallet Playwright test
exist. The real signing path is not verified here.

**Exact manual step (Chrome + Freighter, Testnet):**

1. Open <https://onchain-identity-app.vercel.app>.
2. Connect Freighter and confirm the public key appears.
3. Switch Freighter to Mainnet and confirm the app rejects it.
4. Switch back to Testnet and confirm it is accepted.
5. Change the active account in Freighter and confirm the app updates.
6. Run a read-only profile and credential verification.
7. Submit one write action (mint or issue) that your key is authorized for.
8. Reject one signature request and confirm the UI reports it, not success.
9. Confirm one transaction and open its Explorer receipt.
10. Record the public key, transaction hash, Explorer link and screenshots in
    `LIVE_TESTNET_VERIFICATION.md`.

---

## B-06 — CI green on these commits (Phase 10)

**Status:** blocked on push authorization.

The new examples matrix is in `.github/workflows/examples.yml`. No CI run exists
for this working tree because nothing was pushed.

**Exact remaining action:** review the local commits, then push a branch or open
a pull request. Confirm Contracts, SDK, Backend, Frontend, Examples and Security
are green. Do not weaken a check to get green.

---

## B-07 — SDK release (Phase 7)

**Status:** blocked on registry credentials and a version decision.

The package builds and its tests pass. It is not published.

**Exact remaining action:** choose the version (currently `0.1.0`), update
`CHANGELOG.md`, run `npm run build && npm test`, then
`npm publish --access public` with an npm token. Tag the release. The examples
can keep using `file:../../sdk` until the public package exists.

---

## B-08 — Independent security audit (Phase 8)

**Status:** not commissioned. No audit is claimed.

Use section 5 of `UPDATED_SECURITY_GAP_REPORT.md` as the audit scope. Until an
auditor delivers a report, every document must say **not audited**.

---

## B-09 — Testnet write-path evidence (Phase 9)

**Status:** blocked on a funded Testnet key.

Read-only checks pass. Write steps A, C, F, G, K, L, N, O and P need a funded
key and, for Freighter, a browser. Re-run the gated SDK integration suite and
record every hash, ledger, expected result, actual result and timestamp.

---

## B-10 — Screenshots and recordings (Phase 11)

**Status:** blocked on a browser.

Chrome is not installed in this workspace. The existing screenshots cover the
dashboard, profile, verification and mobile layouts. Missing: connected wallet,
confirmed transaction, dispute workflow, and the two reference applications.
The reference apps are CLI tools, so a terminal capture is the honest
screenshot, not a fabricated UI.

---

## Safe order of work

1. B-06 (push and CI) so every later change is checked.
2. B-01 (public backend) and B-08 (start the audit).
3. B-02 (redeploy ABI v3), then B-09 (write evidence).
4. B-03 (independent oracles) and B-04 (multisig + timelock).
5. B-05 (Freighter manual run) and B-07 (SDK release).
6. B-10 (screenshots) last, from the deployed state.
