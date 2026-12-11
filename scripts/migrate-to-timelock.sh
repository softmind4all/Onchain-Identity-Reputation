#!/usr/bin/env bash
# Deploy the timelock controller and move contract admin rights to it.
#
# Stages are explicit and idempotent where possible. Every privileged call goes
# through the same build -> simulate (root auth) -> sign -> send flow used by
# deploy-testnet.sh, so a 2-of-3 admin can sign with ADMIN_SIGNER_1/2.
#
# Usage:
#   ./scripts/migrate-to-timelock.sh doctor
#   ./scripts/migrate-to-timelock.sh status
#   ./scripts/migrate-to-timelock.sh deploy
#   ./scripts/migrate-to-timelock.sh handover <target-contract-id>
#   ./scripts/migrate-to-timelock.sh schedule --target <id> --function <name> [--args <json>]
#   ./scripts/migrate-to-timelock.sh execute --op-id <n>
#   ./scripts/migrate-to-timelock.sh cancel  --op-id <n>
#   ./scripts/migrate-to-timelock.sh verify
#
# Required env for write stages:
#   ADMIN_ADDRESS     the 2-of-3 admin account (never a contract address)
#   ADMIN_SIGNER_1    local identity name for the first admin signer
# `doctor` and `status` need only ADMIN_ADDRESS; `verify` needs ADMIN_ADDRESS
# plus a READER identity. None of them reads a secret.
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

NETWORK="${NETWORK:-testnet}"
DELAY_SECONDS="${DELAY_SECONDS:-86400}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMELOCK_IDS="$ROOT/deployments/timelock.ids"
CONTRACT_IDS_FILE="${CONTRACT_IDS_FILE:-$ROOT/deployments/testnet.ids}"
WASM_DIR="$ROOT/target/wasm32v1-none/release"

ADMIN_SIGNERS=()
if [[ -n "${ADMIN_SIGNER_1:-}" ]]; then
  ADMIN_SIGNERS+=("$ADMIN_SIGNER_1")
fi
if [[ -n "${ADMIN_SIGNER_2:-}" ]]; then
  ADMIN_SIGNERS+=("$ADMIN_SIGNER_2")
fi
DEPLOYER="${DEPLOYER:-${ADMIN_SIGNER_1:-}}"
EXECUTOR="${EXECUTOR:-$DEPLOYER}"
READER="${READER:-$DEPLOYER}"

log() { printf '%s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing '$1' on PATH"
}

require_admin_address() {
  [[ -n "${ADMIN_ADDRESS:-}" ]] \
    || die "set ADMIN_ADDRESS to the current admin account address"
  [[ "$ADMIN_ADDRESS" =~ ^G[A-Z2-7]{55}$ ]] || die "invalid ADMIN_ADDRESS"
}

require_admin_signers() {
  [[ ${#ADMIN_SIGNERS[@]} -ge 1 ]] \
    || die "set ADMIN_SIGNER_1 to a local identity that can sign for the admin"
  local key
  for key in "${ADMIN_SIGNERS[@]}"; do
    stellar keys public-key "$key" >/dev/null 2>&1 \
      || die "ADMIN_SIGNER '$key' is not a local stellar identity"
  done
}

has_cmd() { command -v "$1" >/dev/null 2>&1; }

# Pure lookup: empty output when undeployed, so read-only stages can report it
# without exiting. Callers that require an id check and die themselves.
resolve_timelock_id() {
  if [[ -n "${TIMELOCK_ID:-}" ]]; then
    printf '%s' "$TIMELOCK_ID"
    return 0
  fi
  [[ -f "$TIMELOCK_IDS" ]] || return 0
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

FAILURES=0
WARNINGS=0
ok() { printf 'ok    %s\n' "$*"; }
warn() { printf 'warn  %s\n' "$*"; WARNINGS=$((WARNINGS + 1)); }
fail() { printf 'FAIL  %s\n' "$*"; FAILURES=$((FAILURES + 1)); }

horizon_account() {
  curl -fsS "https://horizon-$NETWORK.stellar.org/accounts/$1"
}

native_balance_of() {
  horizon_account "$1" \
    | jq -r '([.balances[] | select(.asset_type == "native") | .balance][0] // "0")'
}

balance_at_least() {
  awk -v balance="$1" -v minimum="$2" \
    'BEGIN { exit !(balance + 0 >= minimum + 0) }'
}

# Read-only preflight for the timelock and admin handover. No secret is read;
# missing optional identities are warnings, missing hard requirements fail.
stage_doctor() {
  echo "Timelock preflight — $NETWORK (read-only)"
  echo "------------------------------------------------"

  local cmd
  for cmd in stellar curl jq; do
    if has_cmd "$cmd"; then ok "$cmd available"; else fail "$cmd missing"; fi
  done

  local admin_json=""
  if [[ -z "${ADMIN_ADDRESS:-}" ]]; then
    fail "ADMIN_ADDRESS is unset"
  elif ! [[ "$ADMIN_ADDRESS" =~ ^G[A-Z2-7]{55}$ ]]; then
    fail "ADMIN_ADDRESS is not a Stellar account address"
  else
    ok "ADMIN_ADDRESS is a valid account address"
    if admin_json="$(horizon_account "$ADMIN_ADDRESS" 2>/dev/null)"; then
      local balance med master
      balance="$(native_balance_of "$ADMIN_ADDRESS" 2>/dev/null || echo 0)"
      med="$(printf '%s' "$admin_json" | jq -r '.thresholds.med_threshold')"
      master="$(printf '%s' "$admin_json" | jq -r --arg a "$ADMIN_ADDRESS" \
        '([.signers[] | select(.key == $a) | .weight][0] // 0)')"
      if balance_at_least "$balance" 2; then
        ok "admin balance $balance XLM"
      else
        warn "admin balance $balance XLM is low for fees/reserve"
      fi
      if [[ "$med" -ge 2 && "$master" -eq 0 ]]; then
        ok "admin is multisig (med_threshold $med, master weight $master)"
      else
        warn "admin is not 2-of-3 yet (med_threshold $med, master weight $master)"
      fi
    else
      fail "cannot read $ADMIN_ADDRESS from Horizon"
    fi
  fi

  if [[ ${#ADMIN_SIGNERS[@]} -eq 0 ]]; then
    warn "ADMIN_SIGNER_1/2 unset; write stages need at least ADMIN_SIGNER_1"
  else
    local key pk signer_json signer_balance
    for key in "${ADMIN_SIGNERS[@]}"; do
      if ! has_cmd stellar; then
        warn "cannot resolve ADMIN_SIGNER '$key' without stellar"
        continue
      fi
      if ! pk="$(stellar keys public-key "$key" 2>/dev/null)"; then
        fail "ADMIN_SIGNER '$key' is not a local stellar identity"
        continue
      fi
      ok "ADMIN_SIGNER '$key' -> $pk"
      if [[ -n "$admin_json" ]] && printf '%s' "$admin_json" | jq -e \
        --arg pk "$pk" 'any(.signers[]; .key == $pk and .weight >= 1)' >/dev/null; then
        ok "  $pk is a signer on the admin account"
      else
        warn "  $pk is not yet a signer on the admin account"
      fi
      if signer_json="$(horizon_account "$pk" 2>/dev/null)"; then
        signer_balance="$(native_balance_of "$pk" 2>/dev/null || echo 0)"
        if balance_at_least "$signer_balance" 2; then
          ok "  signer balance $signer_balance XLM"
        else
          warn "  signer balance $signer_balance XLM is low for fees"
        fi
      else
        warn "  signer account not found on $NETWORK"
      fi
    done
  fi
  if [[ ${#ADMIN_SIGNERS[@]} -lt 2 ]]; then
    warn "fewer than two admin signer identities; 2-of-3 actions need two"
  fi

  if [[ -n "$DEPLOYER" ]] && has_cmd stellar; then
    if stellar keys public-key "$DEPLOYER" >/dev/null 2>&1; then
      ok "DEPLOYER '$DEPLOYER' is a local identity"
    else
      warn "DEPLOYER '$DEPLOYER' is not a local identity"
    fi
  else
    warn "DEPLOYER unset (needed to deploy)"
  fi

  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  if [[ -z "$timelock_id" ]]; then
    warn "timelock not deployed (no id in $TIMELOCK_IDS)"
  else
    ok "timelock id $timelock_id"
    if has_cmd stellar && [[ -n "$READER" ]]; then
      local tl_admin tl_delay
      tl_admin="$(read_value "$timelock_id" admin 2>/dev/null || true)"
      tl_delay="$(read_value "$timelock_id" delay 2>/dev/null || true)"
      if [[ -z "$tl_admin" ]]; then
        warn "could not read timelock state"
      elif [[ "$tl_admin" == "${ADMIN_ADDRESS:-}" ]]; then
        ok "timelock admin matches ADMIN_ADDRESS (delay ${tl_delay}s)"
      else
        fail "timelock admin is '$tl_admin', expected ADMIN_ADDRESS"
      fi
    else
      warn "cannot read timelock state without stellar and READER"
    fi
  fi

  if [[ -f "$CONTRACT_IDS_FILE" ]]; then
    ok "contract id file: $CONTRACT_IDS_FILE"
  else
    warn "no contract id file at $CONTRACT_IDS_FILE"
  fi

  echo "------------------------------------------------"
  echo "summary: $FAILURES failure(s), $WARNINGS warning(s)"
  (( FAILURES == 0 )) || exit 1
}

cmd_status() {
  require_admin_address
  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  if [[ -z "$timelock_id" ]]; then
    log "timelock-controller: NOT DEPLOYED"
  else
    log "timelock-controller: $timelock_id"
    if has_cmd stellar && [[ -n "$READER" ]]; then
      log "  admin:            $(read_value "$timelock_id" admin || echo '?')"
      log "  delay (seconds):  $(read_value "$timelock_id" delay || echo '?')"
      log "  operations:       $(read_value "$timelock_id" operation_count || echo '?')"
      log "  expected admin:   $ADMIN_ADDRESS"
    else
      log "  state reads skipped: install stellar and set READER"
    fi
  fi

  [[ -f "$CONTRACT_IDS_FILE" ]] || { log "no contract id file at $CONTRACT_IDS_FILE"; return; }
  if ! has_cmd stellar || [[ -z "$READER" ]]; then
    log "contract admin reads skipped: install stellar and set READER"
    return 0
  fi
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
  require_admin_address
  require_admin_signers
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
  require_cmd stellar
  require_admin_address
  require_admin_signers

  local target="${1:-}"
  [[ -n "$target" ]] || die "usage: handover <target-contract-id>"
  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  [[ -n "$timelock_id" ]] \
    || die "timelock id not found (deploy first or set TIMELOCK_ID)"

  log "Transferring admin of $target to timelock $timelock_id..."
  log "This is signed by the CURRENT admin; it is the one-time handover, not a"
  log "scheduled operation."
  admin_invoke "$target" transfer_admin --new_admin "$timelock_id"
}

cmd_schedule() {
  require_cmd stellar
  require_admin_address
  require_admin_signers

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
  [[ -n "$timelock_id" ]] \
    || die "timelock id not found (deploy first or set TIMELOCK_ID)"

  log "Scheduling $function on $target (args: $args)..."
  admin_invoke "$timelock_id" schedule \
    --target "$target" --function "$function" --args "$args"
  log "Scheduled. Read operation_count for the new id, then wait out the delay."
}

cmd_execute() {
  require_cmd stellar
  [[ -n "$EXECUTOR" ]] || die "set EXECUTOR (or DEPLOYER) to a local identity"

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
  [[ -n "$timelock_id" ]] \
    || die "timelock id not found (deploy first or set TIMELOCK_ID)"

  log "Executing operation $op_id (permissionless; pays fee from $EXECUTOR)..."
  stellar contract invoke \
    --id "$timelock_id" \
    --source-account "$EXECUTOR" \
    --network "$NETWORK" \
    -- execute --op_id "$op_id"
}

cmd_cancel() {
  require_cmd stellar
  require_admin_address
  require_admin_signers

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
  [[ -n "$timelock_id" ]] \
    || die "timelock id not found (deploy first or set TIMELOCK_ID)"

  log "Cancelling operation $op_id..."
  admin_invoke "$timelock_id" cancel --op_id "$op_id"
}

cmd_verify() {
  require_admin_address
  require_cmd stellar
  [[ -n "$READER" ]] || die "set READER to a public account for state reads"

  local timelock_id
  timelock_id="$(resolve_timelock_id)"
  [[ -n "$timelock_id" ]] \
    || die "timelock id not found (deploy first or set TIMELOCK_ID)"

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
    doctor) stage_doctor ;;
    status) cmd_status ;;
    deploy) cmd_deploy ;;
    handover) cmd_handover "$@" ;;
    schedule) cmd_schedule "$@" ;;
    execute) cmd_execute "$@" ;;
    cancel) cmd_cancel "$@" ;;
    verify) cmd_verify ;;
    *) die "unknown command: $cmd (doctor|status|deploy|handover|schedule|execute|cancel|verify)" ;;
  esac
}

main "$@"
