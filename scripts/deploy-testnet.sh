#!/usr/bin/env bash
# Deploy and initialize every contract on Testnet, fail-fast.
#
# Each contract is deployed and initialized back-to-back. Soroban SDK 21.7.6 has
# no constructor support, so deployment and initialization cannot be a single
# transaction. The multisig admin closes the front-running window because
# `initialize` requires the admin's threshold signatures.
#
# Inputs are identities or public keys. No secret is printed.
set -euo pipefail

: "${ADMIN_ADDRESS:?set ADMIN_ADDRESS to the admin/multisig account address}"
: "${DEPLOYER:?set DEPLOYER to the funded deployer identity}"

NETWORK="${NETWORK:-testnet}"
ADMIN_SIGNER_ARGS=()
if [[ -n "${ADMIN_SIGNER_1:-}" ]]; then
  ADMIN_SIGNER_ARGS+=(--sign-with-key "$ADMIN_SIGNER_1")
fi
if [[ -n "${ADMIN_SIGNER_2:-}" ]]; then
  ADMIN_SIGNER_ARGS+=(--sign-with-key "$ADMIN_SIGNER_2")
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WASM_DIR="$ROOT/target/wasm32v1-none/release"

echo "Building contracts..."
(cd "$ROOT" && stellar contract build)

deploy_and_init() {
  local name="$1" wasm="$2" init_fn="$3"
  shift 3
  local init_args=("$@")

  if [[ ! -f "$WASM_DIR/$wasm" ]]; then
    echo "missing WASM: $WASM_DIR/$wasm" >&2
    exit 1
  fi

  echo "Deploying $name..."
  local contract_id
  contract_id="$(
    stellar contract deploy \
      --wasm "$WASM_DIR/$wasm" \
      --source-account "$DEPLOYER" \
      --network "$NETWORK"
  )"
  contract_id="$(printf '%s' "$contract_id" | tail -n 1 | tr -d '[:space:]')"
  if [[ -z "$contract_id" ]]; then
    echo "could not read $name contract id" >&2
    exit 1
  fi
  echo "$name: $contract_id"

  echo "Initializing $name (requires admin authorization)..."
  stellar contract invoke \
    --id "$contract_id" \
    --source-account "$DEPLOYER" \
    --network "$NETWORK" \
    "${ADMIN_SIGNER_ARGS[@]}" \
    -- "$init_fn" "${init_args[@]}"

  printf '%s=%s\n' "$name" "$contract_id" >> "$ROOT/deployments/testnet.ids"
  echo
}

mkdir -p "$ROOT/deployments"
: > "$ROOT/deployments/testnet.ids"

deploy_and_init \
  "soulbound-token" "soulbound_token.wasm" "initialize" \
  --admin "$ADMIN_ADDRESS"

deploy_and_init \
  "credential-registry" "credential_registry.wasm" "initialize" \
  --admin "$ADMIN_ADDRESS"

deploy_and_init \
  "reputation-score" "reputation_score.wasm" "initialize" \
  --admin "$ADMIN_ADDRESS"

deploy_and_init \
  "identity-aggregator" "identity_aggregator.wasm" "initialize" \
  --admin "$ADMIN_ADDRESS"

echo "Configuring aggregator contract pointers..."
stellar contract invoke \
  --id "$(grep '^identity-aggregator=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)" \
  --source-account "$DEPLOYER" \
  --network "$NETWORK" \
  "${ADMIN_SIGNER_ARGS[@]}" \
  -- set_soulbound \
  --soulbound "$(grep '^soulbound-token=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)"

stellar contract invoke \
  --id "$(grep '^identity-aggregator=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)" \
  --source-account "$DEPLOYER" \
  --network "$NETWORK" \
  "${ADMIN_SIGNER_ARGS[@]}" \
  -- set_credential_registry \
  --credential_registry "$(grep '^credential-registry=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)"

stellar contract invoke \
  --id "$(grep '^identity-aggregator=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)" \
  --source-account "$DEPLOYER" \
  --network "$NETWORK" \
  "${ADMIN_SIGNER_ARGS[@]}" \
  -- set_reputation \
  --reputation "$(grep '^reputation-score=' "$ROOT/deployments/testnet.ids" | cut -d= -f2)"

echo
echo "Done. Contract IDs:"
cat "$ROOT/deployments/testnet.ids"
echo
echo "Run the oracle separately. Configure at least two independent oracle"
echo "operators and set the quorum:"
echo "  stellar contract invoke --id \$REPUTATION_ID --source-account \$ADMIN \\"
echo "    --network $NETWORK -- set_min_oracles --min_oracles 2"
