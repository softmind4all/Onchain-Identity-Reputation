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
ADMIN_SIGNERS=()
if [[ -n "${ADMIN_SIGNER_1:-}" ]]; then
  ADMIN_SIGNERS+=("$ADMIN_SIGNER_1")
fi
if [[ -n "${ADMIN_SIGNER_2:-}" ]]; then
  ADMIN_SIGNERS+=("$ADMIN_SIGNER_2")
fi
if [[ ${#ADMIN_SIGNERS[@]} -eq 0 ]]; then
  echo "set ADMIN_SIGNER_1 (and ADMIN_SIGNER_2 for multisig)" >&2
  exit 1
fi

DEPLOYER_PK="$(stellar keys public-key "$DEPLOYER")"
if [[ -z "$DEPLOYER_PK" ]]; then
  echo "DEPLOYER must be a local identity" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WASM_DIR="$ROOT/target/wasm32v1-none/release"
IDS="$ROOT/deployments/testnet.ids"

echo "Building contracts..."
(cd "$ROOT" && stellar contract build)

deploy_contract() {
  local name="$1" wasm="$2"
  if [[ ! -f "$WASM_DIR/$wasm" ]]; then
    echo "missing WASM: $WASM_DIR/$wasm" >&2
    exit 1
  fi

  echo "Deploying $name..." >&2
  local contract_id
  contract_id="$(
    stellar contract deploy \
      --wasm "$WASM_DIR/$wasm" \
      --source-account "$DEPLOYER" \
      --network "$NETWORK" | tail -n 1 | tr -d '[:space:]'
  )"
  if [[ -z "$contract_id" ]]; then
    echo "could not read $name contract id" >&2
    exit 1
  fi
  printf '%s=%s\n' "$name" "$contract_id" >> "$IDS"
  echo "$name: $contract_id" >&2
  printf '%s' "$contract_id"
}

init_contract() {
  local name="$1" contract_id="$2" init_fn="$3"
  shift 3
  echo "Initializing $name (requires admin authorization)..."

  local xdr
  xdr="$(stellar contract invoke \
    --id "$contract_id" \
    --source-account "$ADMIN_ADDRESS" \
    --network "$NETWORK" \
    --build-only \
    -- "$init_fn" "$@")"

  # build-only does not attach Soroban auth entries. Simulate in root mode so
  # the admin's require_auth entry is recorded, then sign it with the admin
  # signer(s). The CLI accepts one --sign-with-key per invocation.
  xdr="$(printf '%s' "$xdr" | stellar tx simulate \
    --source-account "$ADMIN_ADDRESS" \
    --network "$NETWORK" \
    --auth-mode root)"

  local signed_pks=" "
  local key pk
  for key in "${ADMIN_SIGNERS[@]}"; do
    pk="$(stellar keys public-key "$key")"
    if [[ "$signed_pks" == *" $pk "* ]]; then
      continue
    fi
    xdr="$(printf '%s' "$xdr" | stellar tx sign \
      --network "$NETWORK" --sign-with-key "$key" --auto-sign)"
    signed_pks+="$pk "
  done

  printf '%s' "$xdr" | stellar tx send --network "$NETWORK"
  echo
}

mkdir -p "$ROOT/deployments"
: > "$IDS"

SB_ID="$(deploy_contract "soulbound-token" "soulbound_token.wasm")"
init_contract "soulbound-token" "$SB_ID" "initialize" --admin "$ADMIN_ADDRESS"

CR_ID="$(deploy_contract "credential-registry" "credential_registry.wasm")"
init_contract "credential-registry" "$CR_ID" "initialize" --admin "$ADMIN_ADDRESS"

REP_ID="$(deploy_contract "reputation-score" "reputation_score.wasm")"
init_contract "reputation-score" "$REP_ID" "initialize" --admin "$ADMIN_ADDRESS"

AGG_ID="$(deploy_contract "identity-aggregator" "identity_aggregator.wasm")"
init_contract "identity-aggregator" "$AGG_ID" "initialize" \
  --admin "$ADMIN_ADDRESS" \
  --soulbound_contract "$SB_ID" \
  --credential_contract "$CR_ID" \
  --reputation_contract "$REP_ID"

echo "Done. Contract IDs:"
cat "$IDS"
echo
echo "Admin: $ADMIN_ADDRESS"
echo
echo "Run at least two independent oracle operators, then set the quorum with"
echo "the same build -> simulate -> sign -> send flow:"
echo "  stellar contract invoke --id $REP_ID --source-account \$ADMIN \\"
echo "    --network $NETWORK -- set_min_oracles --min_oracles 2"
