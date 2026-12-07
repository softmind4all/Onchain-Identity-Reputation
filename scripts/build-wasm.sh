#!/usr/bin/env bash
# Build the five Soroban contracts reproducibly and record/verify their hashes.
#
# Determinism controls:
#   - --locked: no dependency drift
#   - rust-toolchain.toml pins an exact release, not a floating channel
#   - CARGO_INCREMENTAL=0 and a wiped target dir
#   - --remap-path-prefix for the checkout, cargo registry, rustup home and
#     sysroot, so no machine-specific absolute path is embedded
#
# Usage:
#   scripts/build-wasm.sh            # build and write contracts/wasm-manifest.json
#   scripts/build-wasm.sh --check    # build and fail if the manifest is stale
#
# The manifest describes a *source* build. It is not evidence of what is
# deployed; deployed bytecode is recorded in TESTNET_DEPLOYMENT_EVIDENCE.md.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="wasm32v1-none"
MANIFEST="$ROOT/contracts/wasm-manifest.json"
MODE="${1:---write}"

case "$MODE" in
  --write|--check) ;;
  *) echo "usage: $0 [--check]" >&2; exit 2 ;;
esac

# Every absolute path rustc can bake into the artifact must be remapped to a
# fixed token: the checkout, the dependency registry, and the toolchain. The
# registry matters because panic locations in dependency crates embed
# $CARGO_HOME/registry/src/..., which differs per machine and per user.
CARGO_HOME_DIR="${CARGO_HOME:-$HOME/.cargo}"
RUSTUP_HOME_DIR="${RUSTUP_HOME:-$HOME/.rustup}"
SYSROOT="$(rustc --print sysroot)"

export CARGO_INCREMENTAL=0
export SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-1700000000}"
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$ROOT=/onchain-identity --remap-path-prefix=$CARGO_HOME_DIR=/cargo --remap-path-prefix=$RUSTUP_HOME_DIR=/rustup --remap-path-prefix=$SYSROOT=/rust"

cd "$ROOT"
# Never reuse artifacts from a previous (differently configured) build.
rm -rf "$ROOT/target/$TARGET"
cargo build --locked --workspace --target "$TARGET" --release

python3 - "$ROOT" "$TARGET" "$MODE" "$MANIFEST" <<'PY'
import hashlib
import json
import pathlib
import sys

root, target, mode, manifest_path = sys.argv[1:5]
manifest_path = pathlib.Path(manifest_path)
release = pathlib.Path(root) / "target" / target / "release"

expected = {
    "soulbound-token": "soulbound_token",
    "credential-registry": "credential_registry",
    "reputation-score": "reputation_score",
    "identity-aggregator": "identity_aggregator",
    "timelock-controller": "timelock_controller",
}

contracts = {}
missing = []
for name, artifact in expected.items():
    path = release / f"{artifact}.wasm"
    if not path.exists():
        missing.append(str(path))
        continue
    data = path.read_bytes()
    contracts[name] = {
        "artifact": path.name,
        "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
    }

if missing:
    print("missing wasm artifacts:\n  " + "\n  ".join(missing), file=sys.stderr)
    sys.exit(1)

manifest = {
    "target": target,
    "profile": "release",
    "path_remap": "/onchain-identity",
    "contracts": contracts,
}

if mode == "--write":
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"wrote {manifest_path}")
    for name, entry in contracts.items():
        print(f"  {name}: {entry['sha256']}  ({entry['bytes']} bytes)")
    sys.exit(0)

recorded = json.loads(manifest_path.read_text())
if recorded.get("target") != target:
    print(f"manifest target {recorded.get('target')!r} != {target!r}", file=sys.stderr)
    sys.exit(1)

failed = False
for name, entry in contracts.items():
    expected_entry = recorded.get("contracts", {}).get(name)
    if expected_entry != entry:
        failed = True
        print(f"MISMATCH {name}", file=sys.stderr)
        print(f"  recorded: {expected_entry}", file=sys.stderr)
        print(f"  built:    {entry}", file=sys.stderr)
    else:
        print(f"ok {name}: {entry['sha256'][:16]}…")

if failed:
    print(
        "wasm manifest is stale; rebuild intentionally with "
        "scripts/build-wasm.sh and review the diff",
        file=sys.stderr,
    )
    sys.exit(1)
print(f"all {len(contracts)} wasm artifacts match {manifest_path}")
PY
