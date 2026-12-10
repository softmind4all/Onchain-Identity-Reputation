# Dependency Security Review

This document records the complete `npm audit --json` findings across `app/`, `backend/`, and `sdk/` after applying all safe, semver-compatible upgrades (`next@^14.2.35`, `express@^4.22.3`, and `npm audit fix` without `--force`).

---

## 1. Frontend (`app/`)

**Audit summary:** `2 vulnerabilities (1 critical, 1 high)`

| Package | Type | Severity | Advisory IDs | Dependency Path | Patched / Fix Available | Runtime vs Dev |
|---|---|---|---|---|---|---|
| `next` (`14.2.35`) | Direct | **Critical** | `GHSA-9g9p-9gw9-jx7f`, `GHSA-h25m-26qc-wcjf`, `GHSA-ggv3-7p47-pfv8`, `GHSA-3x4c-7xq6-9pq8`, `GHSA-q4gf-8mx6-v5v3` (range `<=16.3.0-preview.10`) | `app -> next` | `next@16.5.0` (**Breaking major** — requires React 19 & App Router migration) | **Production runtime / SSR server** (note: `app` currently builds as static exportable pages without Server Actions or `next/image` remotePatterns) |
| `postcss` (`<=8.5.22`) | Transitive | **High** | `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | `app -> next -> postcss` | `next@16.5.0` (**Breaking major**) | **Build / development tooling** (CSS compilation only, not executed at runtime) |

### Next.js Compatibility Assessment
`next` was safely upgraded from `14.2.3` to `14.2.35` (the latest 14.x release). Clearing the remaining `<=16.3.0-preview.10` advisories has **no** semver-compatible fix within Next.js 14; it requires a planned major upgrade to Next.js 16 + React 19.

---

## 2. Backend (`backend/`)

**Audit summary:** `2 vulnerabilities (2 high)`

| Package | Type | Severity | Advisory IDs | Dependency Path | Patched / Fix Available | Runtime vs Dev |
|---|---|---|---|---|---|---|
| `toml` (`<=5.0.0`) | Transitive | **High** | `GHSA-82x6-q7mm-w9cf`, `GHSA-v5mp-jgw5-2x6j`, `GHSA-4qx8-w7c3-pj3p`, `GHSA-9j65-hcg3-gc64`, `GHSA-9qmh-m7c6-f92p`, `GHSA-h895-cgqg-jf52` | `backend -> @stellar/stellar-sdk -> toml` | `@stellar/stellar-sdk@17.5.0` (**Breaking major**) | **Production runtime** (only if `StellarTomlResolver` parses untrusted TOML; `backend/` does not invoke `toml.parse()` or `StellarTomlResolver`) |
| `@stellar/stellar-sdk` (`<=15.1.0`) | Direct | **High** | Wrapper advisory via `toml` | `backend -> @stellar/stellar-sdk` | `@stellar/stellar-sdk@17.5.0` (**Breaking major**) | **Production runtime** (unused TOML code path) |

### TOML / Stellar SDK Compatibility Assessment
`express` was safely upgraded from `4.19.2` to `4.22.3`, eliminating all 14 Express-related advisories. The remaining `toml` advisory has **no** compatible fix in `@stellar/stellar-sdk@12.x`; upgrading to `@stellar/stellar-sdk@17.5.0` introduces breaking API changes (`SorobanRpc` → `rpc`, etc.) and requires a dedicated migration.

---

## 3. TypeScript SDK (`sdk/`)

**Audit summary:** `8 vulnerabilities (2 high, 6 moderate)`

| Package | Type | Severity | Advisory IDs | Dependency Path | Patched / Fix Available | Runtime vs Dev |
|---|---|---|---|---|---|---|
| `toml` (`<=5.0.0`) & `@stellar/stellar-sdk` | Transitive / Direct | **High** (2) | Same `GHSA-*` `toml` advisories as `backend/` | `sdk -> @stellar/stellar-sdk -> toml` | `@stellar/stellar-sdk@17.5.0` (**Breaking major**) | **Runtime** (TOML parser unused by `@stellar-identity/sdk`) |
| `minimatch` (`7.0.0 - 11.0.7`) & `@typescript-eslint/*` (`6.16.0 - 8.72.2`) | Transitive / Direct | **Moderate** (6) | `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4` | `sdk -> @typescript-eslint/eslint-plugin -> ... -> minimatch` | `@typescript-eslint/*@8.74.0` (**Breaking major** for ESLint 8) | **Development tooling only** (not shipped in `sdk/dist/` or runtime) |
