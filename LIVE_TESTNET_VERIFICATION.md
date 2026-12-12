# Live Testnet Verification

Public website: **not deployed yet** (no Vercel project exists)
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

## Checks that need the public deployment

Run these after Vercel and (optionally) the backend host are live, and replace
the status column with the observed result.

| # | Check | Status |
|---|---|---|
| 1 | Public URL loads with HTTP 200 over HTTPS | not run |
| 2 | `/` renders and the contract links resolve on stellar.expert | not run |
| 3 | Browser console shows no CSP or JS errors | not run |
| 4 | Static assets load (no 404 in the network panel) | not run |
| 5 | Mobile width (375 px) layout is usable | not run |
| 6 | Freighter connect shows the public key | not run |
| 7 | Wrong Freighter network is rejected with a message | not run |
| 8 | Missing extension shows an error, not a hang | run locally, pass |
| 9 | Rejected signature is surfaced | not run |
| 10 | Profile, score and signal breakdown load for a wallet | not run |
| 11 | Credential verification returns valid/not valid | not run |
| 12 | A Testnet transaction is signed and confirmed, with an explorer link | not run |
| 13 | Backend `/health` passes over HTTPS | not run |
| 14 | Backend `/v1/*` reads work over HTTPS | not run |
| 15 | Redis-backed rate limit and idempotency hold with two instances | not run |
| 16 | 401 on a mutating endpoint without a key | not run |
| 17 | No `S...` secret in deployed bundles | not run |

## Known limitations to disclose on the site

- The admin is a single Testnet key; the quorum is operated by this project.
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
