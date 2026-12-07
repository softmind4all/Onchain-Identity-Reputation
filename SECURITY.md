# Security Policy

This project is a **Stellar Testnet** identity and reputation prototype. It has
**not** been independently audited and is **not** approved for Mainnet or for
real funds. Do not treat a passing test suite as a security assurance.

## Supported versions

| Version | Supported | Notes |
|---|---|---|
| `main` (Testnet) | Yes, best effort | Security reports are welcome |
| Tagged releases | None yet | No release process exists |
| Mainnet deployments | No | None exist, and none are authorized |

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Preferred channel: use GitHub's **private vulnerability reporting** on this
repository (Security tab → "Report a vulnerability"). This creates a private
advisory visible only to the maintainers.

If that is unavailable, open a minimal public issue asking for a private
contact channel and include no exploit detail.

Please include:

- the affected component and file/function;
- the commit or release you tested;
- steps to reproduce or a proof of concept;
- the impact you believe it has (for example: unauthorized mint, score
  manipulation, key exposure);
- whether the issue is already public.

## Response process

These are good-faith targets for a small, unfunded project, not contractual
SLA terms:

1. Acknowledge the report when a maintainer sees it.
2. Reproduce and assess severity.
3. Fix on a private branch where practical, with a regression test.
4. Publish an advisory and the fix, crediting the reporter unless they prefer
   otherwise.
5. If the issue affects deployed Testnet contracts, document it in
   [`SECURITY_REVIEW.md`](SECURITY_REVIEW.md) and
   [`TESTNET_DEPLOYMENT_EVIDENCE.md`](TESTNET_DEPLOYMENT_EVIDENCE.md). Deployed
   contracts are preserved as deployed; a fix may require an approved redeploy.

Please give the maintainers a reasonable window to fix the issue before public
disclosure.

## Scope

In scope:

- `contracts/` — Soroban contracts (authorization, state, scoring, timelock).
- `backend/` — oracle API (auth, rate limiting, idempotency, Horizon/RPC use).
- `sdk/` — signing boundaries, transaction building, commitment helper.
- `app/` — wallet integration, CSP, network guard.
- `.github/` and `scripts/` — CI and deployment tooling.

Out of scope / known and accepted limitations (documented, not vulnerabilities
by themselves):

- The live Testnet admin is a **single key**; the 2-of-3 migration and timelock
  are implemented but not applied. See [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md).
- The two live oracles are operated by this project; the quorum is not
  independent decentralization.
- The reputation signals are gameable by design of the current count-based
  model. See [`docs/scoring-model.md`](docs/scoring-model.md).
- Credential commitments are only as private as the issuer's hashing choice; the
  contract accepts a bare 32-byte value. See
  [`docs/privacy-threat-model.md`](docs/privacy-threat-model.md).
- Test-only dependency advisories (moderate, dev-only) and two documented
  host-only Rust advisories in `.cargo/audit.toml`.

## Dependency and secret hygiene

- `npm audit --audit-level=high` and `cargo audit` run in
  [`.github/workflows/security.yml`](.github/workflows/security.yml).
- No secret key, seed phrase, or API key belongs in the repository. `.env`,
  `.env.local`, and `deployments/` are git-ignored.
- The frontend never receives `ORACLE_SECRET` or `ADMIN_SECRET`; wallet signing
  is delegated to Freighter.

## No bug bounty

There is no paid bug bounty. Reports are handled on a best-effort basis.
