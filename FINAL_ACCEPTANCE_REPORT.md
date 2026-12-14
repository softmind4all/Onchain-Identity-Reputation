# Final Acceptance Report — 2026-12-13

**Scope:** the Stellar Testnet Onchain Identity & Reputation repository.
**Network:** Stellar Testnet only. Nothing was deployed to Mainnet.
**Branch:** `main`, at merge commit `20a0e6b`.
**Status of this report:** self-assessment with captured evidence. It is **not**
an independent audit and does not claim to be one.

Every claim below has a file, a command or a transaction behind it. Where a
check could not run, the item says so and gives the exact blocking step.

---

## 1. What this pass changed

| # | Change | Where |
|---|---|---|
| 1 | Contracts built with the pinned toolchain and deployed a second time with ABI v3 | `TESTNET_DEPLOYMENT_EVIDENCE.md`, "Deployment 2" |
| 2 | Every configured contract ID points at Deployment 2 | `.env.example`, `app/.env.example`, `render.yaml`, `sdk/scripts/verify-testnet-reads.mjs`, `DEPLOYMENT_GUIDE.md`, `README.md`, `VERCEL_DEPLOYMENT.md`, `examples/README.md` |
| 3 | Evidence verifier now checks Deployment 2 | `scripts/verify-testnet-evidence.sh` |
| 4 | Optional oracle API read in the profile page | `app/src/lib/api.ts`, `app/src/app/profile/[address]/page.tsx` |
| 5 | Narrow CORS allowlist for browser reads | `backend/src/app.js`, `backend/tests/app.test.js`, `docs/api.md` |
| 6 | API origin added to the CSP `connect-src` | `app/src/proxy.ts` |
| 7 | Reference-app and API transcripts captured | `docs/evidence/` |
| 8 | UI check against both read paths | `app/scripts/check-deployment2.mjs`, `docs/screenshots/live-profile-deployment2*.png` |
| 9 | Public backend created on Render, with a Key Value store | `docs/evidence/render-deployment2.txt` |
| 10 | Vercel production env set to Deployment 2, then to the public API | `VERCEL_DEPLOYMENT.md`, `docs/screenshots/vercel-deployment2-profile*.png` |

---

## 2. The authoritative deployment

Deployment 2 is the only one built from the current source. Deployment 1
(2026-12-03) is kept in the evidence file as history and still holds its data.

| Contract | Contract ID |
|---|---|
| soulbound-token | `CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5` |
| credential-registry | `CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH` |
| reputation-score (v3) | `CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU` |
| identity-aggregator | `CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME` |
| timelock-controller | not deployed |

Admin: `GBWBTIESY4AWQMQOCZDN2SRQ3NSW3NXUPRWEFXSBGRU4DUPSDGAMI3HQ` (single key).
Oracles: `GBWBTI…I3HQ` and `GDBHXG…2I4F`, both operated by this project,
`min_oracles` = 2, provenance recorded for both.

---

## 3. Evidence

### 3.1 Contracts build and deploy

| Check | Command | Observed |
|---|---|---|
| Format | `cargo fmt --all -- --check` | pass, no output |
| Lint | `cargo clippy --workspace --all-targets -- -D warnings` | pass |
| Unit tests | `cargo test --workspace` | 14 passed, 0 failed |
| Reproducible build | `./scripts/build-wasm.sh --check` | all 5 artifacts match `contracts/wasm-manifest.json` |
| On-chain evidence | `./scripts/verify-testnet-evidence.sh` | `all 4 contracts match the recorded Testnet evidence` |

The verifier reads the public Stellar Expert index and confirms, for each
contract, the address, the creator prefix, the installed wasm hash and zero
recorded errors.

### 3.2 Write path on Deployment 2

All of these are real Testnet transactions; the hashes are in
`TESTNET_DEPLOYMENT_EVIDENCE.md` and the raw output is in `docs/evidence/`.

| Step | Result |
|---|---|
| Two oracle `submit_signals` calls | success, quorum 2 |
| `score` / `signals` | 570; signals 75/85/15/45/25 |
| `mint` soulbound token | success, `has` = true |
| `issue` KYC credential, then `verify` | success, `verify` = true |
| Aggregator `profile` | `has_token:true`, score 570, 1 credential |
| `challenge`, `score`, `resolve_dispute`, `score` | 570 → 0 → 570 |
| `submit_signals` from a non-oracle | rejected (simulation failed) |

### 3.3 API against Deployment 2

The backend ran locally on `:3100` with the Deployment 2 IDs. Full transcript:
`docs/evidence/api-deployment2.txt`.

| Endpoint | HTTP | Key content |
|---|---|---|
| `/health` | 200 | `status: ok` |
| `/v1/contracts` | 200 | the four Deployment 2 IDs, `scoreVersion: 3` |
| `/v1/identity/:address` | 200 | `hasSoulbound:true`, score 570, 1 credential |
| `/v1/credentials/:address` | 200 | `activeCount: 1` |
| `/v1/credentials/:address/KYC` | 200 | `status: valid`, issuer = admin |
| `/v1/issuers/:address` | 200 | `authorized: false` |
| `/v1/disputes/:address` | 200 | `disputeStatus: clear` |
| `/v1/reputation/:address` | 200 | score 570, quorum 2/2, `maxSignalAgeSeconds: 604800` |
| `/v1/oracles` | 200 | 2 oracles with provenance, `contractVersion: 3` |
| `/v1/identity/not-an-address` | 400 | `INVALID_ADDRESS` |
| `POST /signals/:address` with no key | 503 | `ORACLE_API_KEY is not configured` (read-only mode) |
| `OPTIONS /v1/...` from an allowed origin | 204 | CORS headers, `GET, HEAD, OPTIONS` |
| GET from a non-allowed origin | 200 | no `Access-Control-Allow-Origin` |

The 503 on `POST /signals` is correct here: this instance has no oracle key, so
it refuses the write instead of accepting it.

### 3.4 Frontend against Deployment 2

`app/scripts/check-deployment2.mjs` opens the profile page in headless Chromium
against the local production build and the local API. Observed:

```
page: http://localhost:3200/profile/GDNZ3X5NT3ZNT6FQHDMWXEO2DTHUVUFLDW7TCB25YR47R5HCXRIT52U3
oracle api section rendered: true
api line: Score 570, 2 of 2 oracles, dispute clear
api and contract agree: true
api and contract disagree: false
PASS
```

Screenshots: `docs/screenshots/live-profile-deployment2.png` and
`docs/screenshots/live-profile-deployment2-mobile.png`. The page shows the
identity token, the score 570 with its signal table, "No open dispute", and the
"Oracle API view" box that confirms both read paths agree.

### 3.5 Hosted Vercel frontend (first pass, before the API was public)

The Vercel project `onchain-identity-app` now holds the four Deployment 2
contract IDs, and a production deployment of this commit is live at
`https://onchain-identity-app.vercel.app`. Observed in headless Chromium on that
public URL:

```
page: https://onchain-identity-app.vercel.app/profile/GDNZ3X5...52U3
identity: Registered - this address holds a soulbound identity token.
reputation: 570 / 1000, formula reproduces the score
oracle submissions: 2 aggregated, quorum 2
dispute: No open dispute
network: Stellar Testnet, RPC https://soroban-testnet.stellar.org
routes: / 200, /verify 200
```

The served bundle contains the Deployment 2 IDs. Screenshot:
`docs/screenshots/vercel-deployment2-profile.png`. Transcript:
`docs/evidence/vercel-deployment2.txt`.

At that moment the hosted page did **not** show the "Oracle API view" box,
because `NEXT_PUBLIC_API_URL` was still unset. The next section covers the
backend, and after that deploy the box appears on the public page.

### 3.6 Public backend on Render

A Render workspace was created on 2026-12-13. The service
`onchain-identity-oracle` runs the Docker image from `backend/Dockerfile` on
`main`, with the `onchain-identity-redis` Key Value store. All values are
Deployment 2. Observed over HTTPS:

```
GET  /health                     200  status ok, redis for rate limit and idempotency
GET  /v1/contracts               200  Deployment 2 IDs
GET  /v1/identity/:address       200  hasSoulbound true
GET  /v1/reputation/:address     200  score 570, disputeStatus clear
GET  /v1/disputes/:address       200  disputeStatus clear
GET  /v1/credentials/:address    200  activeCount 1
GET  /v1/oracles                 200  total 2
GET  /v1/issuers/:address        200  authorized true
POST /signals/:address (no key)  503  ORACLE_API_KEY is not configured

CORS  allowed origin echoed; other origins get no allow header; OPTIONS 204
```

The public URL is `https://onchain-identity-oracle.onrender.com`. The 503 is
correct: no oracle key is on that instance, so no write can be made through it.
Transcript: `docs/evidence/render-deployment2.txt`.

### 3.7 Tests

| Layer | Result |
|---|---|
| Contracts (`cargo test`) | 14 passed |
| SDK | 37 passed, 1 skipped by design |
| Backend | 122 passed (13 suites), including the 2 new CORS tests |
| Frontend (`jest`) | 38 passed (7 suites) |
| Frontend type check and build | pass |
| Examples | 14 + 15 + verifier tests |

### 3.8 CI

All six workflows ran on `main` at merge commit `20a0e6b`:

| Workflow | Run | Result |
|---|---|---|
| Contracts (`contracts.yml`) | 49159446807 | success |
| SDK (`sdk.yml`) | 49159446812 | success |
| Frontend (`frontend.yml`) | 49159446865 | success |
| Backend (`backend.yml`) | 49159446825 | success |
| Examples (`examples.yml`) | 49159446813 | success (3 matrix jobs) |
| Security audits (`security.yml`) | 49159446746 | success (secret scan, 3 npm audits, cargo audit) |

Pull request #6 (deployment and evidence) and pull request #7 (configuration
switch, CORS allowlist, frontend API read) were merged into `main` on
2026-12-13. The branch `acceptance/2026-12-13-run` is kept, not deleted.

---

## 4. Acceptance table

**PASS** = observed here with captured output or a real transaction.
**PARTIAL** = implemented and tested, but a stated part is missing.
**BLOCKED** = needs an account, a secret, a browser extension or a third party.

| # | Target | Status | Basis |
|---|---|---|---|
| 1 | Publicly deployed and healthy backend | **PASS** | Live on Render; `/health` ok, every `/v1` read 200 with Deployment 2 data, CORS exact-origin |
| 2 | Frontend ↔ backend integration | **PASS** | The public site shows "Oracle API view: Score 570, 2 of 2 oracles" and "The API and the direct contract read agree" |
| 3 | Source matches deployed contracts | **PASS** | Deployment 2 built from HEAD; `version()` = 3; provenance readable; verifier passes |
| 4 | Real Freighter connection and signing | **PASS** (2026-12-14) | Headless Chromium with Freighter 5.54.0: connect, wrong-network reject, signed mint `22fe391d…4b554b`, rejected signature surfaced; see `docs/evidence/freighter-run.txt` |
| 5 | Complete identity lifecycle | **PARTIAL** | Mint, read, revoke exist; no wallet replacement or recovery |
| 6 | Complete credential lifecycle | **PARTIAL** | Issue, verify, expiry and revoke work; no issuer suspension or renewal event |
| 7 | Independent oracle quorum | **PARTIAL** | 2-of-2 works on chain and is verified; both oracles are project-run |
| 8 | Dispute workflow | **PASS** | Open and resolve verified on chain; API reports `clear`/`open`/`unavailable` truthfully |
| 9 | Multisig and timelock admin | **PARTIAL** | Scripts and contract tested in source; live admin is one key; timelock not deployed |
| 10 | Two developer reference apps | **PASS** | `lending-credit` and `dao-governance`, live reads captured |
| 11 | Complete Testnet end-to-end evidence | **PARTIAL** | CLI write path complete; SDK write suite and Freighter steps missing |
| 12 | Reproducible SDK and contract builds | **PASS** | SDK build reproducible; wasm manifest matches on the same commit |
| 13 | Green CI/CD | **PASS** | Six workflows green, including Contracts, SDK and Frontend |
| 14 | Security and privacy documentation | **PASS** | Threat model and gap report; no independent audit claimed |
| 15 | Consistent acceptance reports | **PASS** | Deployment 1 marked as history; Deployment 2 is named everywhere as current |

---

## 5. Not done, and why

1. **Render deployment (item 1).** Done on 2026-12-13: the service and the Key
   Value store are live, and every read is verified over HTTPS. Still open in
   this item: no signing secret is set, so the public API cannot write. See 3.6.
2. **Vercel environment (item 2).** Done on 2026-12-13: the four
   `NEXT_PUBLIC_*_CONTRACT` values hold the Deployment 2 IDs,
   `NEXT_PUBLIC_API_URL` points at the public backend, and the live profile page
   shows both reads and their agreement.
3. **Freighter (item 4).** Done on 2026-12-14. The official 5.54.0 extension
   was loaded in headless Chromium with the `newdeployer` wallet. Connect,
   wrong-network reject, a signed mint and a rejected signature all behaved as
   specified. Evidence: `docs/evidence/freighter-run.txt`. Only the active
   account-switch check remains; see `REMAINING_BLOCKERS.md` (B-05).
4. **Independent oracles and audit.** Both need third parties.
5. **SDK publish.** Needs an npm token.
6. **Timelock.** Contract is implemented and tested; deploying and handing over
   the admin is an irreversible admin action that needs the owner's approval.

---

## 6. Reproduce

```bash
# 1. Contracts
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
./scripts/build-wasm.sh --check
./scripts/verify-testnet-evidence.sh        # reads Deployment 2 from chain

# 2. Backend against Deployment 2
cd backend && npm ci
SOULBOUND_CONTRACT=CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5 \
CREDENTIAL_CONTRACT=CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH \
REPUTATION_CONTRACT=CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU \
AGGREGATOR_CONTRACT=CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME \
STELLAR_SOURCE_ACCOUNT=GBWBTIESY4AWQMQOCZDN2SRQ3NSW3NXUPRWEFXSBGRU4DUPSDGAMI3HQ \
CORS_ALLOWED_ORIGINS=http://localhost:3200 PORT=3100 npm start

# 3. Frontend
cd app && cp .env.example .env.local   # already holds the Deployment 2 IDs
npm ci && npm run build && npx next start -p 3200
node scripts/check-deployment2.mjs     # headless Chromium, writes screenshots

# 4. Tests
(cd backend && npm test)
(cd app && npx jest && npm run build)

# 5. CI (manual dispatch needs a token with actions:write)
gh workflow run "Contracts" --ref <branch>
```
