# Remaining Blockers

**Date:** 2026-12-13
**Rule:** every item below needs an external account, a secret, a funded key, a
third party or your explicit authorization.

**Update 2026-12-13 (second pass):** a Rust toolchain and Stellar CLI were
installed in the workspace, so the contracts were built, checked against the
reproducible-build manifest and deployed as a **second** Testnet deployment
with ABI v3. Every repository configuration now names it. All six CI workflows
are green on `main`. Deployment 1 is unchanged. B-02, B-06, B-09 and B-10 are
closed or partly closed; each item says what is left.

**Dashboard state:** the Vercel project now holds the four Deployment 2 contract
IDs, and a production deployment of the current commit is live at
`https://onchain-identity-app.vercel.app` (verified 2026-12-13, transcript in
`docs/evidence/vercel-deployment2.txt`). The Render environment variables are
still unset, because the service was never created. `NEXT_PUBLIC_API_URL` is
empty until a public backend exists.

---

## B-01 — Public backend and Redis (Phase 1)

**Status:** closed on 2026-12-13. Done. The service is live on Render.

- URL: `https://onchain-identity-oracle.onrender.com`
- Service `onchain-identity-oracle` (`srv-dcfgev0m7kps73e9t77g`), Docker,
  free plan, frankfurt.
- Key Value store `onchain-identity-redis` (`red-dcfged0473hc73ajcgbg`), used
  for rate limiting and idempotency.
- `/health` reports `rateLimitStore: redis`, `idempotencyStore: redis`,
  `oracleSubmission: false`.
- Every `/v1` read returns 200 with Deployment 2 data.
- CORS answers only `https://onchain-identity-app.vercel.app`.
- Transcript: `docs/evidence/render-deployment2.txt`.

What is still open here: no signing secret is set, so the public API cannot
write. Writes stay CLI-only. The free plan also sleeps when idle.

The plan below is kept as the record of how the service was made:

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
frontend needs no signing secret. The frontend now calls this backend through
`NEXT_PUBLIC_API_URL`, which is set in the Vercel project.

---

## B-02 — Contracts match source (Phase 2)

**Status:** mostly done on 2026-12-13; the service switch is left.

Done and verified:

- Rust 1.100.1 and Stellar CLI 30.0.1 installed in the workspace.
- `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test --workspace`
  pass; `scripts/build-wasm.sh --check` reports all 5 artifacts match
  `contracts/wasm-manifest.json`.
- A new Friendbot-funded deployer deployed four contracts and initialized
  them. They form **Deployment 2**; its IDs, hashes and transactions are in
  `TESTNET_DEPLOYMENT_EVIDENCE.md`. Deployment 1 is untouched.
- `version()` returns 3; `min_oracles` 2, `max_signal_age` 604800,
  `dispute_window` 3600, oracle provenance readable.
- Write path verified: two oracle submissions, score 570, soulbound mint, KYC
  issue and verify, aggregator profile, dispute open/resolve, and a rejected
  non-oracle submission.

Repository configuration is done: `app/.env.example`, `.env.example`,
`render.yaml`, the SDK verification script, the evidence verifier and the docs
all name Deployment 2, and `scripts/verify-testnet-evidence.sh` passes against
it.

What is left:

1. ~~Set the four `NEXT_PUBLIC_*_CONTRACT` values in the Vercel project and
   redeploy.~~ Done on 2026-12-13; the live site reads Deployment 2. Left: set
   `NEXT_PUBLIC_API_URL` there and `CORS_ALLOWED_ORIGINS` on the API after the
   backend deploy (B-01).
2. Apply `render.yaml` on Render (B-01) and set the same IDs there.
3. Deploy the timelock controller (it was not deployed).
4. Test stale-signal rejection, which needs more than seven days of ledger
   time.
5. Nothing was deployed to Mainnet and nothing should be.

---

## B-03 — Independent oracle operators (Phase 5)

**Status:** blocked on third-party participation.

Deployment 2 has `min_oracles = 2` and two oracles with provenance records,
but both keys are project-run and one of them is the admin. That is not
independent decentralization. Deployment 1 is unchanged and still has two
project-run oracles.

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

**Status:** mostly done on 2026-12-14. One step is left.

A headless Chromium with the official Freighter / Varial 5.54.0 extension was
loaded against the live site. Steps 1-4 and 6-9 below were run with the
`newdeployer` wallet (the Deployment 2 admin): connect, wrong-network reject,
switch back, read-only profile, a signed mint (`22fe391d…4b554b`, ledger
6241581), and a cancelled signature that the UI reports as rejected. Evidence:
`docs/evidence/freighter-run.txt` and `docs/screenshots/freighter-*.png`.

What is left: step 5, change the active account in the extension and confirm
the app updates. That needs a second account in the same wallet.

The run also found that the 4 s bridge timeout covered the user approval. It
now applies only to the handshake; approval gets 120 s. Source and unit test
pass, but the live site was not redeployed.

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

**Status:** done on 2026-12-13.

Pull requests #6 and #7 were merged into `main`. All six workflows ran on the
merge commit `20a0e6b` and passed: Contracts, SDK, Frontend, Backend, Examples
(3 matrix jobs) and Security (secret scan, 3 npm audits, cargo audit).

Every workflow already had `workflow_dispatch` in its `on:` block, so a manual
run works from the Actions tab once the token has `actions:write`. This
environment's token does not, which is why the runs were triggered by pushes.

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

**Status:** partly done on 2026-12-13.

On Deployment 2 the CLI write path is verified with real transactions: oracle
submissions, quorum score, soulbound mint, credential issue and verify,
aggregator read, dispute open and resolve, and a rejected non-oracle write.
Every hash is in `TESTNET_DEPLOYMENT_EVIDENCE.md`.

Still missing:

1. The same steps through the SDK integration suite (`RUN_TESTNET_WRITES=1`),
   which needs a funded key in the environment.
2. The Freighter steps (B-05), which need a browser.
3. Stale-signal rejection, which needs more than seven days of ledger time.

---

## B-10 — Screenshots and recordings (Phase 11)

**Status:** partly done.

Captured as files:

- terminal output for both reference apps (`docs/evidence/`);
- Deployment 2 write-path transcripts;
- the profile page in headless Chromium, desktop and mobile
  (`docs/screenshots/live-profile-deployment2*.png`), with the comment
  "The API and the direct contract read agree".

Still missing: a connected Freighter wallet, a confirmed transaction in the UI,
and the dispute workflow in the UI. These need the extension and a wallet
(B-05), not a browser engine.

---

## Safe order of work

1. B-06 (push and CI) so every later change is checked.
2. B-01 (public backend) and B-08 (start the audit).
3. B-02 (redeploy ABI v3), then B-09 (write evidence).
4. B-03 (independent oracles) and B-04 (multisig + timelock).
5. B-05 (Freighter manual run) and B-07 (SDK release).
6. B-10 (screenshots) last, from the deployed state.
