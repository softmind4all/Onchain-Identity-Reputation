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

## Captured since 2026-12-14

[`freighter-run.txt`](freighter-run.txt) records a real Freighter run against
the live site: connect, wrong-network reject, a signed mint
(`22fe391d…4b554b`) and a cancelled signature. Screenshots are
`docs/screenshots/freighter-*.png`. The extension was loaded in headless
Chromium from the official 5.54.0 release.

## Not captured

Still missing: changing the active account in the extension and confirming the
app follows it (needs a second account), and the dispute workflow in the UI.
These are the wallet items left in
[`REMAINING_BLOCKERS.md`](../../REMAINING_BLOCKERS.md) (B-05, B-10).
