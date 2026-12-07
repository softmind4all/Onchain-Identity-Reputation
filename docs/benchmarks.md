# Reproducible Builds and Benchmarks

## Reproducible WASM

`contracts/wasm-manifest.json` records the SHA-256 and byte size of all five
contract artifacts built from source.

```bash
make wasm        # build and refresh the manifest (review the diff)
make wasm-check  # rebuild and fail if the manifest is stale
```

Determinism controls in `scripts/build-wasm.sh`:

- `cargo build --locked` — no dependency drift.
- `rust-toolchain.toml` pins an exact release (`1.100.1`), not `stable`, so a
  toolchain upgrade cannot silently change the hashes. Bump the pin and the
  manifest together.
- `CARGO_INCREMENTAL=0` and the target directory is removed before building.
- `SOURCE_DATE_EPOCH=1700000000`.
- `--remap-path-prefix` for the checkout, `$CARGO_HOME`, `$RUSTUP_HOME` and the
  rustc sysroot. The registry remap matters: dependency panic locations embed
  `$CARGO_HOME/registry/src/...`, which differs per machine and per user, so
  remapping only the checkout is not enough.

Verified on 2026-12-07: a clean rebuild after deleting `target/wasm32v1-none`
produced identical hashes for all five contracts, and a copy of the tree at a
different path built with a different `CARGO_HOME` matched the manifest too.

**These hashes describe the current source, not the deployed contracts.** The
Testnet bytecode is older and is recorded by hash in
`TESTNET_DEPLOYMENT_EVIDENCE.md`. Never edit the manifest to match a deployed
contract, and never treat a manifest match as deployment evidence.

## Contract gas baselines

```bash
make bench-contracts
```

The Soroban test host reports cumulative CPU instructions and memory bytes.
These are **relative regression baselines**; the host under-counts versus the
compiled Wasm guest, so do not convert them directly into fees.

Measured on 2026-12-07 (debug test host, `soroban-sdk 21.7.6`):

| Contract / operation | CPU instructions | Memory bytes |
|---|---:|---:|
| `reputation-score.submit_signals` | 103,005 | 14,224 |
| `reputation-score.score` | 83,869 | 8,310 |
| `credential-registry.issue` | 99,872 | 13,337 |
| `credential-registry.verify` | 42,039 | 5,037 |
| `credential-registry.revoke` | 89,936 | 11,456 |
| `identity-aggregator.profile` | 236,021 | 27,226 |

`profile` is the most expensive path because it cross-calls three contracts.

## Backend load baseline

```bash
make bench-backend
# or: cd backend && node bench/load.mjs --requests 2000 --concurrency 50
```

The harness starts the real Express app, bypasses the rate limiter (tested
separately), and measures the unauthenticated `/health` endpoint. It does not
include Horizon or Soroban latency.

Local result on 2026-12-07 (`500` requests, concurrency `20`, Node 24):

| Metric | Value |
|---|---:|
| Throughput | ~2,549 req/s |
| p50 | 7.14 ms |
| p95 | 17.13 ms |
| p99 | 18.77 ms |

Treat this as a laptop/CI smoke baseline, not a capacity plan. Re-run on the
target hardware before making SLO claims.
