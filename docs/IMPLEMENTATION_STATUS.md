# Implementation status

Canonical requirement status lives in
[`ECOSYSTEM_COVERAGE_AUDIT.md`](ECOSYSTEM_COVERAGE_AUDIT.md). Acceptance-gate
evidence lives in [`END_TO_END_VERIFICATION.md`](END_TO_END_VERIFICATION.md).
This page only says where each required deliverable actually is, because
several have established names from earlier passes.

Baseline: `main@1df9e04`, 2026-12-11. Measured locally: 91 contract tests,
33 SDK tests (+1 skipped), 117 backend tests, 31 frontend tests, 10 sample-app
tests, WASM manifest match.

| Required deliverable | Location | Status |
|---|---|---|
| `ECOSYSTEM_COVERAGE_AUDIT.md` | [`ECOSYSTEM_COVERAGE_AUDIT.md`](ECOSYSTEM_COVERAGE_AUDIT.md) | Complete |
| `IMPLEMENTATION_STATUS.md` | this file | Complete (index) |
| `PRODUCTION_READINESS.md` | [`../PRODUCTION_READINESS.md`](../PRODUCTION_READINESS.md) | Complete |
| `SECURITY_REVIEW.md` | [`../SECURITY_REVIEW.md`](../SECURITY_REVIEW.md) | Complete (internal review only) |
| `PRIVACY_THREAT_MODEL.md` | [`privacy-threat-model.md`](privacy-threat-model.md) | Complete |
| `ORACLE_OPERATOR_GUIDE.md` | [`oracle-operators.md`](oracle-operators.md) | Complete (renamed) |
| `ISSUER_GUIDE.md` | not written | **Open**; issuance rules are covered by `docs/architecture.md` and the contract tests |
| `DEVELOPER_INTEGRATION_GUIDE.md` | [`DEVELOPER_INTEGRATION_GUIDE.md`](DEVELOPER_INTEGRATION_GUIDE.md) | Complete |
| `TESTNET_DEPLOYMENT_EVIDENCE.md` | [`../TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md) | Complete; deployed bytecode predates ABI v3 |
| `END_TO_END_VERIFICATION.md` | [`END_TO_END_VERIFICATION.md`](END_TO_END_VERIFICATION.md) | Complete (gates 8 and 9 fail) |
| `MAINNET_READINESS_CHECKLIST.md` | not written | **Open**; blockers are listed in `PRODUCTION_READINESS.md` §3 and `END_TO_END_VERIFICATION.md` |
| `SECURITY_ARCHITECTURE.md` | not written | **Open**; `SECURITY_REVIEW.md` covers threats and controls |
| `PRODUCTION_SECURITY_CHECKLIST.md` | not written | **Open**; `PRODUCTION_READINESS.md` §4 is the closest existing artifact |
| `API.md` | [`api.md`](api.md) | Complete |
| `TTL keeper` | [`ttl-keeper.md`](ttl-keeper.md) | Runbook complete; code in `backend/src/ttl-keeper.js` |

## Deliberately not written

`ISSUER_GUIDE`, `MAINNET_READINESS_CHECKLIST`,
`SECURITY_ARCHITECTURE` and `PRODUCTION_SECURITY_CHECKLIST` were not authored
in this pass. Creating them would restate existing content without new
evidence, and the required information is already in the canonical documents
above. They remain open deliverables.

## What this pass changed

1. Versioned read API (`/v1`) with tests: `backend/src/protocol-api.js`,
   `backend/src/protocol-reader.js`.
2. Standalone public-SDK sample and CI: `examples/identity-verifier`,
   `.github/workflows/examples.yml`.
3. Audit and gate evidence: `ECOSYSTEM_COVERAGE_AUDIT.md`,
   `END_TO_END_VERIFICATION.md`, `api.md`,
   `DEVELOPER_INTEGRATION_GUIDE.md`.
4. CI fix: gitleaks false positive on public contract addresses in test
   fixtures (`.gitleaks.toml` scoped to two reviewed commits; literals
   replaced).

No contract, SDK or frontend source changed in this pass, so their deployed and
tested status is unchanged from `cf6577e`.
