# Contracts

Five Soroban contracts, one crate each. All are built for `wasm32v1-none` with
the toolchain pinned in `../rust-toolchain.toml`.

| Crate | Purpose |
|---|---|
| `soulbound-token` | Non-transferable identity token |
| `credential-registry` | Issuance, verification and revocation of credentials |
| `reputation-score` | Oracle-fed weighted score with quorum and disputes |
| `identity-aggregator` | Cross-contract profile read |
| `timelock-controller` | Delayed admin execution (not deployed) |

## Build

```bash
./scripts/build-wasm.sh --check   # build and compare with wasm-manifest.json
./scripts/build-wasm.sh           # build and rewrite the manifest on purpose
```

`wasm-manifest.json` pins the SHA-256 of each artifact. The path remap makes the
build independent of the checkout location. Update the manifest only when the
source changes on purpose, and review the hash diff.

## Deploy

`../scripts/deploy-testnet.sh` deploys and initializes the four protocol
contracts to Testnet. The current IDs and transaction hashes are in
`../TESTNET_DEPLOYMENT_EVIDENCE.md`. Never deploy to Mainnet.

`stellar contract build` (used by the deploy script) does not apply the path
remap, so the module hash installed on chain differs from the manifest hash.
Both values are recorded in the deployment evidence.
