# Run evidence

This folder holds **captured command output**, not screenshots and not
mock-ups. Each file records what a command printed. Transaction hashes are
copied from that output and can be checked on Stellar Expert.

## Read-only runs against Deployment 1

| File | What ran | Result |
|---|---|---|
| [`lending-credit-run.txt`](lending-credit-run.txt) | `npm start -- <subject> KYC` in `examples/lending-credit` | `eligible: false`, exit 3 |
| [`dao-governance-run.txt`](dao-governance-run.txt) | `npm start -- <subject> KYC` in `examples/dao-governance` | `eligible: false`, `voteWeight: 0`, exit 3 |

Both runs submit no transaction, so there is no transaction hash. Exit code 3
is the documented "not eligible" result of the example CLI, not a crash
(`examples/*/src/index.mjs`).

## Runs against Deployment 2 (ABI v3, 2026-12-13)

| File | What ran |
|---|---|
| [`abi-surface-2026-12-13.txt`](abi-surface-2026-12-13.txt) | `version`, `min_oracles`, `max_signal_age`, `dispute_window`, `admin`, `oracles`, `oracle_provenance` on the new reputation contract |
| [`reputation-write-path.txt`](reputation-write-path.txt) | Two oracle `submit_signals` calls, then `score`, `signals`, `submission_count`, `oracle_provenance` |
| [`identity-write-path.txt`](identity-write-path.txt) | `mint` a soulbound token, `add_issuer`, `issue` KYC, `verify`, then aggregator `profile` |
| [`dispute-flow.txt`](dispute-flow.txt) | `challenge`, `is_disputed`, `dispute`, `score` during the dispute, `resolve_dispute`, then `is_disputed` and `score` again |
| [`unauthorized-write-rejected.txt`](unauthorized-write-rejected.txt) | `submit_signals` from an address that is not an oracle: simulation fails |
| [`api-deployment2.txt`](api-deployment2.txt) | Every `/v1` endpoint, the 400 path, the read-only `POST` refusal and the CORS preflight, from a local backend pointed at Deployment 2 |

The browser check that compares the contract read with the API read is
`app/scripts/check-deployment2.mjs`. It writes
`docs/screenshots/live-profile-deployment2.png` and the mobile version.

The contract IDs, admin, oracle set and every transaction hash are listed in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../../TESTNET_DEPLOYMENT_EVIDENCE.md),
section "Deployment 2".

## Deployment 4 validation drill (2026-12-14)

Deployment 4 is a fresh single-admin validation deployment from current source,
separate from the live Deployment 3 hosted services.

| File | Contents |
|---|---|
| [`deployment4-verification.json`](deployment4-verification.json) | 34 Deployment 4 setup/lifecycle/recovery checks (27 expected SUCCESS, 5 expected FAILED, 2 CLI wrong-auth NOT_FOUND) |
| [`deployment4-lifecycle-evidence.json`](deployment4-lifecycle-evidence.json) | Full lifecycle state transitions, 16 transaction hashes, 12 negative cases, quota/dispute/correction/selective disclosure/suspension/expiry/history |
| [`deployment4-recovery-evidence.json`](deployment4-recovery-evidence.json) | Recovery begin/cancel/complete evidence and final token ownership (complete tx `2f6536…`, SUCCESS ledger 6248983; old owner has no token, new owner has the preserved token, pending recovery cleared) |
| [`deployment4-recovery-early-attempt.json`](deployment4-recovery-early-attempt.json) | Early `complete_recovery` attempt rejected before the contract delay elapsed |
| [`deployment4-sdk-dual-auth-recovery.json`](deployment4-sdk-dual-auth-recovery.json) | SDK dual-auth recovery rehearsal: all-in-one and prepare/sign/submit handoff begin + old-owner cancel, all SUCCESS; final token holder unchanged and no pending recovery |
| [`deployment4-sdk-dual-auth-recovery.txt`](deployment4-sdk-dual-auth-recovery.txt) | Captured log of the dual-auth rehearsal, including the first-run orphan begin tx and its cleanup cancel |
| [`deployment4-lending-cli.json`](deployment4-lending-cli.json) | Lending CLI output for eligible Deployment 4 borrower |
| [`deployment4-browser-e2e.txt`](deployment4-browser-e2e.txt) | Lending web Playwright tests with mocked Freighter bridge, SEP-53, eligibility and selective disclosure |
| [`deployment4-app-e2e.txt`](deployment4-app-e2e.txt) | Main app Playwright browser smoke tests (4 passed) |
| [`deployment4-contracts-verification.txt`](deployment4-contracts-verification.txt) | cargo fmt/clippy/test and WASM manifest verification |
| [`deployment4-npm-verification.txt`](deployment4-npm-verification.txt) | Earlier clean SDK/backend/app/examples/lending-web lint, build, test and `npm audit` transcript (all suites passing; see also `deployment4-examples-verification.txt` and post-change `dual-auth-verification.txt`) |
| [`deployment4-examples-verification.txt`](deployment4-examples-verification.txt) | Standalone re-run of dao-governance (15) and identity-verifier (10) |
| [`dual-auth-verification.txt`](dual-auth-verification.txt) | Post-change SDK lint/build/tests (8 suites, 63 passed, 1 skipped), app lint/tests (40 passed)/build/Playwright (4 passed) transcript |
| [`deployment4-ttl-keeper-rehearsal.json`](deployment4-ttl-keeper-rehearsal.json) | Deployment 4 TTL keeper rehearsal: 11/11 probes SUCCESS, 21 ledger keys measured before/after, 15 existing entries extended (+5,019 to +10,165 ledgers) |
| [`deployment4-ttl-keeper-rehearsal.txt`](deployment4-ttl-keeper-rehearsal.txt) | Captured log of the TTL keeper rehearsal, including the earlier concurrent-run sequence failures, the sequential fix and verification details |
| [`ttl-dispute-verification-2026-12-14.txt`](ttl-dispute-verification-2026-12-14.txt) | Post-change SDK lint/build/tests (8 suites, 63 passed), backend 133 tests (14 suites), app lint/53 tests (9 suites)/build/4 Playwright tests |
| [`deployment-readonly-recheck-2026-12-14.txt`](deployment-readonly-recheck-2026-12-14.txt) | Read-only recheck: Deployment 3 contract/WASM evidence and 2-of-3 admin posture, SDK reads on Deployment 3 and Deployment 4, 34/34 Deployment 4 transaction statuses (including recovery completion) and 16/16 lifecycle transactions re-verified via RPC, final recovery ownership reads, hosted frontend/backend health and served Deployment 3 IDs |
| [`full-local-acceptance-2026-12-14.txt`](full-local-acceptance-2026-12-14.txt) | Complete local acceptance run at baseline `d4cd423`: cargo fmt/clippy/test (123 passed, 3 ignored), 5/5 WASM manifest check, SDK lint/build/coverage (63 passed), backend 133, app 53 + 4 Playwright, lending root 22/web 6, dao 15, verifier 10; exit 0 |
| [`deployment4-real-freighter-extension-flow.txt`](deployment4-real-freighter-extension-flow.txt) | Real Freighter/Varial 5.54.0 extension in a temporary Playwright profile: lending gateway connect, SEP-53 sign-in, Deployment 4 policy read, selective disclosure accepted; no secret/salt material recorded |
| [`readonly-testnet-and-dependency-checks-2026-12-14.txt`](readonly-testnet-and-dependency-checks-2026-12-14.txt) | Read-only D3 contract/admin checks, 11/11 SDK reads on D3 and D4, hosted service checks, and npm audit summary across all seven packages |

Screenshots: [`../screenshots/deployment4-lending-eligible.png`](../screenshots/deployment4-lending-eligible.png),
[`../screenshots/deployment4-disclosure-verified.png`](../screenshots/deployment4-disclosure-verified.png),
[`../screenshots/deployment4-real-freighter-eligibility-rejected.png`](../screenshots/deployment4-real-freighter-eligibility-rejected.png)
and [`../screenshots/deployment4-real-freighter-disclosure.png`](../screenshots/deployment4-real-freighter-disclosure.png).

Synthetic credential pack and salts used by these tests were kept under `/tmp`
and are not committed.

## Captured since 2026-12-14

[`freighter-run.txt`](freighter-run.txt) records a real Freighter run against
the live site: connect, wrong-network reject, a signed mint
(`22fe391d…4b554b`) and a cancelled signature. Screenshots are
`docs/screenshots/freighter-*.png`. The extension was loaded in headless
Chromium from the official 5.54.0 release.

## Not captured

Still missing: real-extension/browser evidence of the reputation dispute
workflow in the main app UI and the main-app recovery handoff flow through the
real extension (the controls, SDK handoff and tests exist and Playwright smoke
passes, but those flows were not driven through Freighter). The real-extension
lending run currently records the negative eligibility state because the D4
borrower token was recovered; the earlier positive eligible verdict is in
`deployment4-lending-cli.json` and `deployment4-browser-e2e.txt`. These are the
wallet items left in [`REMAINING_BLOCKERS.md`](../../REMAINING_BLOCKERS.md)
(B-05, B-10).
