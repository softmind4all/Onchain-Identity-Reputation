# Contributing

Thank you for your interest in contributing to Stellar Onchain Identity & Reputation.

## Project Structure

```
contracts/            Soroban smart contracts (Rust)
  soulbound-token/    Non-transferable identity token
  credential-registry/ Credential issuance, verification, revocation
  reputation-score/   Oracle-fed weighted scoring with signal-age expiry
  identity-aggregator/ Cross-contract profile API
  timelock-controller/ Delayed admin execution (implemented, not deployed)
  shared/             Reserved shared constants (currently unused)

sdk/                  TypeScript SDK for dApp integration
backend/              Oracle REST service
app/                  Next.js reference frontend
docs/                 Architecture, audit, Testnet evidence
```

## Getting Started

### Prerequisites

- Rust + targets: `rustup target add wasm32-unknown-unknown wasm32v1-none`
- Rust components: `rustup component add rustfmt clippy`
- Stellar CLI: `cargo install --locked stellar-cli` (or a release binary)
- Node.js **20.9+** (required by Next.js 16); CI uses Node 22, see `.nvmrc`
- The Rust toolchain, components and wasm targets are pinned in
  `rust-toolchain.toml`, so `cargo` installs the right set automatically

### Verify the contracts

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
stellar contract build
```

### Verify the SDK

```bash
cd sdk
npm ci
npm run build
npm test
```

The Testnet integration test is skipped by default. It runs only with
`STELLAR_IDENTITY_E2E=1` and deployed contract IDs. See
[`docs/testnet-deployment.md`](docs/testnet-deployment.md).

### Verify the backend

```bash
cd sdk && npm ci && npm run build
cd ../backend
npm ci
npm test
```

### Verify the frontend

```bash
cd sdk && npm ci && npm run build
cd ../app
npm ci
npm test
npm run build
```

## How to Contribute

1. Browse open issues — look for `good first issue` or `help wanted` labels.
2. Comment on the issue to claim it before starting work.
3. Fork the repo and create a branch:
   `feat/<short-topic>`, `fix/<short-topic>`, `docs/<short-topic>`, or
   `test/<short-topic>`. Keep one logical change per branch.
4. Write code and tests. Every behavioural contract function needs a test;
   getters should be covered where they encode a policy (for example quorum or
   freshness).
5. Run `make verify` (or the relevant checks above) before opening a PR.
   JavaScript suites enforce coverage thresholds; add tests rather than
   lowering them. `make evidence` and `make admin` are read-only Testnet
   checks.
6. Open a pull request against `main`. Fill in the PR template.

### Commit messages

Use a scoped conventional subject, for example:

```text
fix(backend): reject API keys of the wrong length
feat(contracts): expire stale oracle submissions
docs(security): add the private disclosure policy
```

Explain *why* in the body when the change is not obvious. Do not mix a
refactor, a dependency bump, and a behaviour change in one commit.

### Pull request checklist

- [ ] The change is scoped to one problem and references an issue.
- [ ] Tests were added or updated; existing tests were not deleted.
- [ ] `cargo fmt`, `cargo clippy`, and `cargo test` pass for contract changes.
- [ ] SDK/backend/frontend checks pass for the layers touched.
- [ ] Documentation was updated when behaviour, interfaces, or counts changed.
- [ ] No secret, seed phrase, `.env`, or deployment state is included.
- [ ] No claim of an independent audit or Mainnet readiness was added.

## Contract Contribution Guidelines

- Each contract function must have a doc comment explaining its purpose.
- All new functions must include at least one `#[test]`.
- Do not remove existing tests.
- Keep `no_std` — do not add `std` dependencies to contract logic.
- Bump TTL on new persistent or instance state.
- Require authorization for every privileged write.
- Do not change the scoring weights or range without updating
  [`docs/architecture.md`](docs/architecture.md) and the SDK tests.

## SDK Contribution Guidelines

- Use the typed clients; do not duplicate transaction-building or RPC logic.
- Read calls must simulate; write calls must prepare, sign, submit, and confirm.
- Keep contract value conversion in `sdk/src/convert.ts`.
- Add a unit test for every conversion or signer change.
- Run `npm run build && npm test` from `sdk/`.

## Security and Privacy

- Never commit secret keys, seed phrases, or `.env` files.
- Do not deploy to Mainnet.
- Report security issues privately using the process in
  [SECURITY.md](SECURITY.md); do not open a public issue with exploit detail.
- Do not claim an independent audit has occurred.
- Preserve the documented oracle and admin trust assumptions.

## Code of Conduct

Be respectful. Constructive feedback only. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the MIT
License in [LICENSE](LICENSE).
