#!/usr/bin/env bash
# Deploy the timelock controller and move contract admin rights to it.
#
# Stages are explicit and idempotent where possible. Every privileged call goes
# through the same build -> simulate (root auth) -> sign -> send flow used by
# deploy-testnet.sh, so a 2-of-3 admin can sign with ADMIN_SIGNER_1/2.
#
# Usage:
#   ./scripts/migrate-to-timelock.sh status
#   ./scripts/migrate-to-timelock.sh deploy
#   ./scripts/migrate-to-timelock.sh handover <target-contract-id>
#   ./scripts/migrate-to-timelock.sh schedule --target <id> --function <name> [--args <json>]
#   ./scripts/migrate-to-timelock.sh execute --op-id <n>
#   ./scripts/migrate-to-timelock.sh cancel  --op-id <n>
#   ./scripts/migrate-to-timelock.sh verify
#
# Required env:
#   ADMIN_ADDRESS     the 2-of-3 admin account (never a contract address)
#   ADMIN_SIGNER_1    local identity name for the first admin signer
# Optional env:
#   ADMIN_SIGNER_2    second signer (required once the account is 2-of-3)
#   DEPLOYER          funded identity used to deploy and pay fees (default: ADMIN_SIGNER_1)
#   TIMELOCK_ID       timelock contract id (else read from deployments/timelock.ids)
#   DELAY_SECONDS     delay for new operations (default 86400)
#   CONTRACT_IDS_FILE contract id list (default deployments/testnet.ids)
#   EXECUTOR          identity that sends execute/cancel transactions (default: DEPLOYER)
#   NETWORK           Stellar network name (default: testnet)
#
# Public keys only are printed. No secret is read, printed, or stored.
set -euo pipefail

: "${ADMIN_ADDRESS:?set ADMIN_ADDRESS to the current admin account address}"
: "${ADMIN_SIGNER_1:?set ADMIN_SIGNER_1 to a local identity that can sign for the admin}"

NETWORK="${NETWORK:-testnet}"
DELAY_SECONDS="${DELAY_SECONDS:-86400}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMELOCK_IDS="$ROOT/deployments/timelock.ids"
CONTRACT_IDS_FILE="${CONTRACT_IDS_FILE:-$ROOT/deployments/testnet.ids}"
WASM_DIR="$ROOT/target/wasm32v1-none/release"

ADMIN_SIGNERS=("$ADMIN_SIGNER_1")
if [[ -n "${ADMIN_SIGNER_2:-}" ]]; then
  ADMIN_SIGNERS+=("$ADMIN_SIGNER_2")
fi
DEPLOYER="${DEPLOYER:-$ADMIN_SIGNER_1}"
EXECUTOR="${EXECUTOR:-$DEPLOYER}"
READER="${READER:-$DEPLOYER}"

log() { printf '%s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing '$1' on PATH"
}

resolve_timelock_id() {
  if [[ -n "${TIMELOCK_ID:-}" ]]; then
    printf '%s' "$TIMELOCK_ID"
    return
  fi
  [[ -f "$TIMELOCK_IDS" ]] || die "TIMELOCK_ID is unset and $TIMELOCK_IDS does not exist"
  awk -F= '$1 == "timelock-controller" { print $2 }' "$TIMELOCK_IDS" | tail -n 1
}

# Build -> simulate with root auth -> attach each signer's signature -> send.
# Prints the sent transaction XDR result.
admin_invoke() {
  local contract_id="$1"
  shift

  local xdr
  xdr="$(stellar contract invoke \
    --id "$contract_id" \
    --source-account "$ADMIN_ADDRESS" \
    --network "$NETWORK" \
    --build-only \
    -- "$@")"

  xdr="$(printf '%s' "$xdr" | stellar tx simulate \
    --source-account "$ADMIN_ADDRESS" \
    --network "$NETWORK" \
    --auth-mode root)"

  local key pk signed_pks=" "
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
}

# Read a contract's `admin` getter through simulation. No state is written.
read_admin() {
  local contract_id="$1"
  stellar contract invoke \
    --id "$contract_id" \
    --source-account "$READER" \
    --network "$NETWORK" \
    --send=no \
    -- admin 2>/dev/null | tr -d '"[:space:]'
}

read_value() {
  local contract_id="$1" fn="$2"
  stellar contract invoke \
    --id "$contract_id" \
    --source-account "$READER" \
    --network "$NETWORK" \
    --send=no \
    -- "$fn" 2>/dev/null | tr -d '"[:space:]'
}

cmd_status() {
  local timelock_id
  timelock_id="$(resolve_timelock_id || true)"
  if [[ -z "$timelock_id" ]]; then
    log "timelock-controller: NOT DEPLOYED"
  else
    log "timelock-controller: $timelock_id"
    log "  admin:            $(read_value "$timelock_id" admin || echo '?')"
    log "  delay (seconds):  $(read_value "$timelock_id" delay || echo '?')"
    log "  operations:       $(read_value "$timelock_id" operation_count || echo '?')"
    log "  expected admin:   $ADMIN_ADDRESS"
  fi

  [[ -f "$CONTRACT_IDS_FILE" ]] || { log "no contract id file at $CONTRACT_IDS_FILE"; return; }
  log ""
  log "contract admins:"
  local name id admin
  while IFS='=' read -r name id; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    admin="$(read_admin "$id" || echo '?')"
    local state="single/other"
    if [[ -n "$timelock_id" && "$admin" == "$timelock_id" ]]; then
      state="timelock"
    fi
    printf '  %-22s %s  admin=%s  [%s]\n' "$name" "$id" "$admin" "$state"
  done < "$CONTRACT_IDS_FILE"
}

cmd_deploy() {
  require_cmd stellar
  if [[ -n "$(resolve_timelock_id || true)" ]]; then
    die "timelock already recorded in $TIMELOCK_IDS; refusing to deploy a second one"
  fi
  [[ "$DELAY_SECONDS" =~ ^[0-9]+$ ]] || die "DELAY_SECONDS must be an integer"
  (( DELAY_SECONDS >= 3600 )) || die "DELAY_SECONDS must be at least 3600"

  log "Building contracts..."
  (cd "$ROOT" && stellar contract build)
  [[ -f "$WASM_DIR/timelock_controller.wasm" ]] \
    || die "missing $WASM_DIR/timelock_controller.wasm"

  log "Deploying timelock-controller..."
  local contract_id
  contract_id="$(stellar contract deploy \
    --wasm "$WASM_DIR/timelock_controller.wasm" \
    --source-account "$DEPLOYER" \
    --network "$NETWORK" | tail -n 1 | tr -d '[:space:]')"
  [[ -n "$contract_id" ]] || die "could not read the deployed contract id"

  mkdir -p "$(dirname "$TIMELOCK_IDS")"
  printf 'timelock-controller=%s\n' "$contract_id" > "$TIMELOCK_IDS"
  log "timelock-controller: $contract_id"

  log "Initializing (admin=$ADMIN_ADDRESS, delay=${DELAY_SECONDS}s)..."
  admin_invoke "$contract_id" initialize \
    --admin "$ADMIN_ADDRESS" --delay_seconds "$DELAY_SECONDS"

  log "Deployed. Run 'status' next, then hand each contract over with 'handover'."
}

cmd_handover() {
  local target="${1:-}"
  [[ -n "$target" ]] || die "usage: handover <target-contract-id>"
  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  [[ -n "$timelock_id" ]] || die "timelock id not found"

  log "Transferring admin of $target to timelock $timelock_id..."
  log "This is signed by the CURRENT admin; it is the one-time handover, not a"
  log "scheduled operation."
  admin_invoke "$target" transfer_admin --new_admin "$timelock_id"
}

cmd_schedule() {
  local target="" function="" args="[]"
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --target) target="${2:-}"; shift 2 ;;
      --function) function="${2:-}"; shift 2 ;;
      --args) args="${2:-}"; shift 2 ;;
      *) die "unknown schedule option: $1" ;;
    esac
  done
  [[ -n "$target" && -n "$function" ]] \
    || die "usage: schedule --target <id> --function <name> [--args <json>]"

  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  [[ -n "$timelock_id" ]] || die "timelock id not found"

  log "Scheduling $function on $target (args: $args)..."
  admin_invoke "$timelock_id" schedule \
    --target "$target" --function "$function" --args "$args"
  log "Scheduled. Read operation_count for the new id, then wait out the delay."
}

cmd_execute() {
  local op_id=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --op-id) op_id="${2:-}"; shift 2 ;;
      *) die "unknown execute option: $1" ;;
    esac
  done
  [[ -n "$op_id" ]] || die "usage: execute --op-id <n>"
  local timelock_id
  timelock_id="$(resolve_timelock_id)"

  log "Executing operation $op_id (permissionless; pays fee from $EXECUTOR)..."
  stellar contract invoke \
    --id "$timelock_id" \
    --source-account "$EXECUTOR" \
    --network "$NETWORK" \
    -- execute --op_id "$op_id"
}

cmd_cancel() {
  local op_id=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --op-id) op_id="${2:-}"; shift 2 ;;
      *) die "unknown cancel option: $1" ;;
    esac
  done
  [[ -n "$op_id" ]] || die "usage: cancel --op-id <n>"
  local timelock_id
  timelock_id="$(resolve_timelock_id)"

  log "Cancelling operation $op_id..."
  admin_invoke "$timelock_id" cancel --op_id "$op_id"
}

cmd_verify() {
  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  [[ -n "$timelock_id" ]] || die "timelock id not found"

  local failures=0
  local timelock_admin
  timelock_admin="$(read_value "$timelock_id" admin || true)"
  if [[ "$timelock_admin" != "$ADMIN_ADDRESS" ]]; then
    log "FAIL timelock admin is '$timelock_admin', expected '$ADMIN_ADDRESS'"
    failures=$((failures + 1))
  fi

  local name id admin
  while IFS='=' read -r name id; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    admin="$(read_admin "$id" || echo '?')"
    if [[ "$admin" == "$timelock_id" ]]; then
      log "ok   $name -> timelock"
    else
      log "FAIL $name admin is '$admin', expected timelock $timelock_id"
      failures=$((failures + 1))
    fi
  done < "$CONTRACT_IDS_FILE"

  if (( failures > 0 )); then
    die "$failures check(s) failed"
  fi
  log "All admin checks passed."
}

main() {
  local cmd="${1:-status}"
  shift || true
  case "$cmd" in
    status) cmd_status ;;
    deploy) cmd_deploy ;;
    handover) cmd_handover "$@" ;;
    schedule) cmd_schedule "$@" ;;
    execute) cmd_execute "$@" ;;
    cancel) cmd_cancel "$@" ;;
    verify) cmd_verify ;;
    *) die "unknown command: $cmd (status|deploy|handover|schedule|execute|cancel|verify)" ;;
  esac
}

main "$@"
