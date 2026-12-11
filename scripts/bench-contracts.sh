#!/usr/bin/env bash
# Run the contract gas baselines.
#
# Soroban's test host reports CPU instructions and memory bytes consumed. These
# are regression baselines, not a fee quote: the host under-counts compared to
# the compiled Wasm guest, so compare runs against each other, not against
# ledger fees.

set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.cargo/bin:$PATH"

for package in reputation-score credential-registry identity-aggregator; do
  echo "== ${package} =="
  cargo test -p "$package" benchmark_gas -- --ignored --nocapture
done
