# Live Testnet Verification

> **Read the date on each section.** The 2026-12-12 and 2026-12-13 checks were
> run against Deployment 1 (2026-12-03). The repository and the live site now
> use Deployment 2 (2026-12-13); see
> [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md). The last
> section records the 2026-12-14 Deployment 2 live run.

Public website: **https://onchain-identity-app.vercel.app** (deployed 2026-12-12)
Backend API: **not deployed yet**
Last update: 2026-12-12

This file records observed results. Local results come from the production
build served on this machine with the four Testnet contract IDs. Update it
with the public URLs and re-run the checks after deployment.

## Evidence collected locally on 2026-12-12

| Check | Command | Result |
|---|---|---|
| Contract identity, wasm hash, creator | `./scripts/verify-testnet-evidence.sh` | 4/4 match; invocations 5, 4, 6, 3; zero recorded errors |
| Live reads through the SDK | `node sdk/scripts/verify-testnet-reads.mjs` | 8/11 succeeded; score 637; 2 oracles; quorum 2; 2 submissions |
| ABI methods missing on the deployed contract | same script | `version()`, `dispute_window()`, `max_signal_age()` fail with `MissingValue` (see F-01) |
| Production build | `next build` with Testnet IDs | pass; route `/` dynamic |
| Rendered page | `curl` of the started build | 200, CSP with nonce, "Stellar Testnet" panel with 4 explorer links |
| Browser test | `npx playwright test` | pass: heading and wallet panel visible, CSP nonce present, no-wallet click shows an alert |
| Backend health | `GET /health` on the running container | `{"status":"ok", "rateLimitStore":"memory", ...}` |
| Backend read API | `GET /v1/identity/<subject>` in the container | live profile `{hasSoulbound:false, reputationScore:637, credentialCount:0}` |
| Backend reputation API | `GET /v1/reputation/<subject>` | 200 with score 637, median signals, `maxSignalAgeSeconds: null` |
| Secret scan | `grep` over `app/.next/static` and git history | no key material found |

Subject used: `GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX`

## Checks on the public deployment (run 2026-12-12)

| # | Check | Observed |
|---|---|---|
| 1 | Public URL loads with HTTP 200 over HTTPS | pass: HTTP/2 200, `strict-transport-security` present |
| 2 | `/` renders and the contract links resolve | pass: heading, "Network: Testnet", 4 addresses with stellar.expert links (5 links total) |
| 3 | Browser console free of CSP or JS errors | pass: 0 console errors, 0 page errors on load |
| 4 | Static assets load | pass: 13 of 13 `/_next/static` scripts returned 200 |
| 5 | Mobile width (375 px) layout | pass: no horizontal overflow (0 px); screenshot `docs/screenshots/live-mobile.png` |
| 6 | Freighter connect shows the public key | **not run** — no browser with the extension in this environment |
| 7 | Wrong Freighter network is rejected | **not run** — same reason |
| 8 | Missing extension shows an error, not a hang | pass on the live site: after the 4 s bridge timeout the page shows "Freighter is not installed or is unavailable" and re-enables the button |
| 9 | Rejected signature is surfaced | **not run** |
| 10 | Profile, score and signal breakdown for a wallet | **not run** (needs a wallet connection) |
| 11 | Credential verification returns valid/not valid | **not run** |
| 12 | Testnet transaction signed and confirmed with an explorer link | **not run** |
| 13 | Backend `/health` over HTTPS | not deployed |
| 14 | Backend `/v1/*` over HTTPS | not deployed |
| 15 | Redis rate limit and idempotency across instances | not deployed |
| 16 | 401 on a mutating endpoint without a key | not deployed; covered by unit tests only |
| 17 | No `S...` secret in deployed bundles | pass: 13 bundles scanned, no key material and no `ORACLE_SECRET`/`ADMIN_SECRET` name |

Desktop screenshot: `docs/screenshots/live-desktop.png` (shows the Testnet
panel and four explorer-linked contract IDs).

Console and layout checks used a headless Chromium against the public URL.
Wallet signing cannot be checked without the Freighter extension; run checks
6, 7 and 9-12 by hand in a normal browser before calling the demo complete.

## Public verification surfaces (added 2026-12-12, deployed)

Live checks against <https://onchain-identity-app.vercel.app> with the
documented subject `GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX`:

| Check | Observed |
|---|---|
| `/verify` renders and accepts an address | pass |
| Invalid address rejected before any network call | pass ("Enter a Stellar public key…") |
| Identity status read without a wallet | pass: "Not registered" (true for this address) |
| Reputation read | pass: 637 / 1000 |
| Score explanation | pass: `min(1000, floor(sum(signal × weight) / 100)) = 637`, matches on chain |
| Signal freshness | pass: last update 2026-12-03, shown as stale (8 days) |
| Dispute status | shown as unavailable: deployed contract predates disputes |
| Manual credential checks for unnamed types | pass: KYC, DAO and StellarDeveloper shown as absent |
| Event-based discovery | returns no types for this address (no events in the RPC window) |
| `/profile/<address>` | pass: renders, copy-address and copy-link work |
| Address with no identity | pass: "Not registered" shown, no error |
| Mobile 375 px, verify and profile | pass: no horizontal overflow |
| Console errors | 0 |
| Screenshots | `docs/screenshots/live-verify.png`, `live-profile.png`, `live-verify-mobile.png` |

Wallet connect, signing and transaction submission still need a browser with
the Freighter extension and were not run.

## Known limitations to disclose on the site

- The admin is a single Testnet key; the quorum is operated by this project.
- Identity registration is operator-issued: only the contract admin can mint,
  so a visitor cannot self-register from the site.
- There is no identity recovery or wallet migration; see
  [`docs/identity-recovery.md`](docs/identity-recovery.md).
- Credential types are discovered from about 7 days of contract events; older
  credentials are invisible unless their type is checked by hand.
- Identity recovery and wallet migration are not implemented: a lost wallet
  means a lost identity, because the token is bound to the address.
- Disputes, signal ageing and oracle provenance exist in source but not in the
  deployed reputation bytecode, so those reads return `null`.
- Reputation signals are oracle-fed; revoking a credential does not
  automatically change a score.
- Testnet only. The app refuses Mainnet unless `NEXT_PUBLIC_ALLOW_MAINNET` is
  exactly `true`, and it must stay `false` for this deployment.

## How to reproduce the local evidence

```bash
cd app
NEXT_PUBLIC_STELLAR_NETWORK=testnet \
NEXT_PUBLIC_NETWORK_PASSPHRASE="Test SDF Network ; September 2015" \
NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org \
NEXT_PUBLIC_SOULBOUND_CONTRACT=CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY \
NEXT_PUBLIC_CREDENTIAL_CONTRACT=CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V \
NEXT_PUBLIC_REPUTATION_CONTRACT=CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2 \
NEXT_PUBLIC_AGGREGATOR_CONTRACT=CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE \
npm run build && npm run start -- -p 3300

# in another shell
curl -s localhost:3300/ | grep -o "Stellar Testnet"
npx playwright test        # reuseExistingServer, so start on port 3100 first
```

## Re-check 2026-12-13 (read-only, no transactions)

These checks were run in the repository workspace. They did not write to
Testnet and did not change any contract state.

| Check | Command | Observed |
|---|---|---|
| Public frontend still serves over HTTPS | `curl https://onchain-identity-app.vercel.app/` | HTTP 200 |
| Contract evidence | `scripts/verify-testnet-evidence.sh` | 4/4 WASM hashes match; invocations 5, 4, 6, 3 |
| Live SDK reads | `node sdk/scripts/verify-testnet-reads.mjs` | 8/11; score 637; 2 oracles; quorum 2; 2 submissions |
| Missing ABI methods | same script | `version()`, `dispute_window()`, `max_signal_age()` still fail with `MissingValue` |
| Direct dispute read | SDK `ReputationScoreClient.dispute` | `MissingValue`; the deployed bytecode has no dispute method |
| Backend image | `docker build -f backend/Dockerfile .` | exit 0 |
| Backend read-only mode | container with no signing secrets | `/health` reports `oracleSubmission:false`, `issuerManagement:false` |
| Backend read API | container `GET /v1/*` | identity 637, reputation 637, credentials `absent`, oracles 2, disputes `unavailable` |
| Unauthorized mutation | container `POST /signals/:address` | **401** with no key and with a wrong key |
| Input validation | container `GET /v1/identity/not-an-address` | **400 INVALID_ADDRESS** |
| Reference app A | `examples/lending-credit` against Testnet | real reads; `eligible:false` with exact failed checks |
| Reference app B | `examples/dao-governance` against Testnet | real reads; `eligible:false` with exact failed checks |

The backend checks used a local container on `localhost:3301`. There is still
**no public backend URL**. A local container is not a public deployment.

## Real Freighter run, 2026-12-14

A headless Chromium with the official Freighter / Varial 5.54.0 extension was
loaded against the live site, and the wallet was imported from the project's
`newdeployer` identity (the Deployment 2 admin). Full transcript:
[`docs/evidence/freighter-run.txt`](docs/evidence/freighter-run.txt).

| # | Check | Observed |
|---|---|---|
| 6 | Freighter connect shows the public key | pass: "Connected: GBWB…I3HQ (TESTNET)"; profile loads for `GBWBTI…I3HQ` |
| 7 | Wrong Freighter network is rejected | pass: on Main Net the app shows "Connected: … (PUBLIC)", "Wrong network. Switch Freighter to Testnet and reconnect." and no dashboard |
| — | Switch back to Test Net | pass: the app connects and reloads the profile |
| 10 | Profile, score and signal breakdown for a wallet | pass: identity profile and reputation panel render for the connected address |
| 9 | Rejected signature is surfaced | pass: revoke request cancelled in Freighter; app shows "Revoke identity: The user rejected this request." |
| 12 | Testnet transaction signed and confirmed | pass: mint signed in Freighter; tx `22fe391d…4b554b` SUCCESS at ledger 6241581; profile then shows "Soulbound Token: Issued" |

Screenshots: `docs/screenshots/freighter-connected-profile.png`,
`freighter-wrong-network.png`, `freighter-sign-popup.png`,
`freighter-signature-rejected.png`.

Transaction:
<https://stellar.expert/explorer/testnet/tx/22fe391dc53ef65f11dc2a0f739e9893ac551746138295c71285902a7c4b554b>

Still **not run**: changing the active account in the extension and confirming
the app follows it. That needs a second account in the same wallet; the app
restores the wallet on mount, so a change is picked up on reload.

### Fixed on 2026-12-14

The connection step applied the 4 s bridge timeout to `requestAccess()`, so a
person had to approve the extension prompt within 4 s. `app/src/lib/freighter.ts`
now gives the approval its own 120 s timeout and keeps the 4 s fail-fast only
for the `isConnected` handshake. Source and unit test pass; the live site was
not redeployed in this run.

## Live run on the deployed site, 2026-12-14

Site: <https://onchain-identity-app.vercel.app>. Commit `85431d2`. The live
build serves the four Deployment 2 IDs on `/` and `/verify` (checked in the
served HTML). The deployed client bundle contains the 120 s approval timeout.

| Check | Observed |
|---|---|
| Deployment 2 IDs in the live HTML | pass: `CC2BB7…`, `CAWAOD…`, `CC6WC4…`, `CBZCIO…` on `/` and `/verify` |
| Connect after a 10 s delay | pass: Account 2 connected after a 10 s wait, so the old 4 s limit no longer aborts the approval |
| Account switch, two accounts | pass: Account 2 `GCLF2K4P…UGZB` connected, then Account 1 `GBWBTI…I3HQ` connected on reload |
| Wrong network | pass: on Main Net the app shows `Connected: … (PUBLIC)` and "Wrong network. Switch Freighter to Testnet and reconnect." |
| Switch back to Test Net | pass: connected, profile loads |
| Signed write | pass: credential `FREIGHTER_TEST` for `GDNZ3X…`; tx `0a2d09cd…5052d0` SUCCESS at ledger 6242519; API reports `status: valid` |
| Rejected signature | pass: cancel on a revoke shows "Revoke credential: The user rejected this request." |

Screenshots: `docs/screenshots/freighter-account-switch.png`,
`freighter-issue-confirmed.png`, `freighter-revoke-rejected.png`,
`freighter-wrong-network-live.png`, `freighter-testnet-live.png`.

Transaction:
<https://stellar.expert/explorer/testnet/tx/0a2d09cdac5f75f05eb3ff430108d58f10418ccc27914bbff1aa67a3505052d0>

### Fixed on 2026-12-13

The local container test found that `/v1/disputes/:address` reported
`disputed:false` on the deployed contract that cannot answer `dispute()`.
That was a false "clear" result. The reader now distinguishes an unsupported
method from a real `null` answer, and the API returns
`disputeStatus:"unavailable"`, `disputed:null`. Unit and container tests cover
it.
