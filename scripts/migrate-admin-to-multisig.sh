#!/usr/bin/env bash
# Migrate the live admin account of the deployed contracts to a 2-of-3
# multisig, in two time-separated stages.
#
# Stage 1 (`add-signers`) grants three signers weight 1 but keeps the master
# key enabled, so control has not moved yet. Stage 2 (`finalize`) runs only
# after TIMELOCK_SECONDS have elapsed, then disables the master key and sets
# the low/medium/high thresholds to 2/2/2.
#
# The delay is a timelock on the migration, not a cryptographic timelock on
# future admin calls: Stellar account multisig has no on-chain time delay, and
# these contracts store their admin at initialization. See
# docs/multisig-admin.md for what that does and does not guarantee.
#
# Inputs are PUBLIC keys, except ADMIN_IDENTITY, which names a local Stellar
# identity holding the current admin secret. No secret is printed or stored.
#
# Stages:
#   doctor         read-only; check tools, identity, balance, signer keys, state
#   status         read-only; print the live account state (ADMIN_ADDRESS only)
#   add-signers    add SIGNER_1..3 and record the timelock start
#   finalize       after the delay, disable the master key and set 2/2/2
#   verify         read-only; assert the final 2-of-3 state
#
# `status`, `verify` and `doctor` never read a secret. Only `add-signers` and
# `finalize` need ADMIN_IDENTITY (a local identity holding the master key).
set -euo pipefail

NETWORK="${NETWORK:-testnet}"
TIMELOCK_SECONDS="${TIMELOCK_SECONDS:-86400}"
MIN_BALANCE_XLM="${MIN_BALANCE_XLM:-2}"
STAGE="${1:-status}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_FILE="$ROOT/deployments/admin-multisig.state"
HORIZON="https://horizon-${NETWORK}.stellar.org"

SIGNERS=("${SIGNER_1:-}" "${SIGNER_2:-}" "${SIGNER_3:-}")

die() {
  echo "error: $*" >&2
  exit 1
}

require_admin_address() {
  [[ -n "${ADMIN_ADDRESS:-}" ]] \
    || die "set ADMIN_ADDRESS to the admin account public key"
  [[ "$ADMIN_ADDRESS" =~ ^G[A-Z2-7]{55}$ ]] || die "invalid ADMIN_ADDRESS"
}

require_signers() {
  local i name key
  for i in 1 2 3; do
    name="SIGNER_$i"
    key="${!name:-}"
    [[ -n "$key" ]] || die "set $name to signer $i's public key"
    [[ "$key" =~ ^G[A-Z2-7]{55}$ ]] || die "not a Stellar public key: $key"
  done
  local unique
  unique="$(printf '%s\n' "${SIGNERS[@]}" | sort -u | wc -l)"
  [[ "$unique" -eq 3 ]] || die "signer public keys must be distinct"
  for key in "${SIGNERS[@]}"; do
    [[ "$key" != "$ADMIN_ADDRESS" ]] || die "a signer cannot be the admin account"
  done
}

account_json() {
  curl -fsS "$HORIZON/accounts/$ADMIN_ADDRESS"
}

print_status() {
  local account
  account="$(account_json)" || die "could not read $ADMIN_ADDRESS from $HORIZON"
  printf '%s' "$account" | jq --arg admin "$ADMIN_ADDRESS" '{
    thresholds,
    master_weight: ([.signers[] | select(.key == $admin) | .weight][0] // 0),
    signer_count: (.signers | length),
    signers: [.signers[] | {key, weight, type}]
  }'
}

chain_has_signer() {
  local account
  account="$(account_json)" || return 1
  printf '%s' "$account" | jq -e --arg key "$1" \
    'any(.signers[]; .key == $key and .weight >= 1)' > /dev/null
}

require_stellar_cli() {
  command -v stellar > /dev/null 2>&1 \
    || die "the Stellar CLI (stellar) is required for this stage"
}

require_admin_identity() {
  : "${ADMIN_IDENTITY:?set ADMIN_IDENTITY to a local identity holding the current admin key}"
  local admin_pk
  admin_pk="$(stellar keys public-key "$ADMIN_IDENTITY")"
  [[ "$admin_pk" == "$ADMIN_ADDRESS" ]] \
    || die "ADMIN_IDENTITY resolves to $admin_pk, not ADMIN_ADDRESS"
}

account_json_for() {
  curl -fsS "$HORIZON/accounts/$1"
}

native_balance_of() {
  account_json_for "$1" \
    | jq -r '([.balances[] | select(.asset_type == "native") | .balance][0] // "0")'
}

balance_at_least() {
  awk -v balance="$1" -v minimum="$2" \
    'BEGIN { exit !(balance + 0 >= minimum + 0) }'
}

FAILURES=0
WARNINGS=0
ok() { printf 'ok    %s\n' "$*"; }
warn() { printf 'warn  %s\n' "$*"; WARNINGS=$((WARNINGS + 1)); }
fail() { printf 'FAIL  %s\n' "$*"; FAILURES=$((FAILURES + 1)); }
has_cmd() { command -v "$1" >/dev/null 2>&1; }

# Read-only preflight. Never signs, never prints a secret, and never fails on
# a warning (unfunded signer, pending timelock) but exits non-zero on a
# missing requirement.
stage_doctor() {
  echo "Admin multisig preflight — $NETWORK (read-only)"
  echo "------------------------------------------------"

  local cmd
  for cmd in curl jq; do
    if has_cmd "$cmd"; then ok "$cmd available"; else fail "$cmd missing"; fi
  done
  if has_cmd stellar; then
    ok "stellar available ($(stellar --version 2>/dev/null | head -n 1))"
  else
    fail "stellar missing (needed by add-signers/finalize)"
  fi

  if [[ -z "${ADMIN_ADDRESS:-}" ]]; then
    fail "ADMIN_ADDRESS is unset"
  elif ! [[ "$ADMIN_ADDRESS" =~ ^G[A-Z2-7]{55}$ ]]; then
    fail "ADMIN_ADDRESS is not a Stellar account address"
  else
    ok "ADMIN_ADDRESS is a valid account address"
    if account_json >/dev/null 2>&1; then
      local balance
      balance="$(native_balance_of "$ADMIN_ADDRESS" 2>/dev/null || echo 0)"
      if balance_at_least "$balance" "$MIN_BALANCE_XLM"; then
        ok "admin balance $balance XLM (>= $MIN_BALANCE_XLM)"
      else
        warn "admin balance $balance XLM is below $MIN_BALANCE_XLM"
      fi
      print_status
    else
      fail "cannot read $ADMIN_ADDRESS from $HORIZON"
    fi
  fi

  if [[ -z "${ADMIN_IDENTITY:-}" ]]; then
    warn "ADMIN_IDENTITY unset (add-signers/finalize need it)"
  elif has_cmd stellar; then
    local admin_pk
    if admin_pk="$(stellar keys public-key "$ADMIN_IDENTITY" 2>/dev/null)"; then
      if [[ "$admin_pk" == "${ADMIN_ADDRESS:-}" ]]; then
        ok "ADMIN_IDENTITY '$ADMIN_IDENTITY' resolves to the admin address"
      else
        fail "ADMIN_IDENTITY resolves to $admin_pk, not the admin address"
      fi
    else
      fail "ADMIN_IDENTITY '$ADMIN_IDENTITY' is not a local stellar identity"
    fi
  else
    warn "cannot resolve ADMIN_IDENTITY without stellar"
  fi

  local i name key
  for i in 1 2 3; do
    name="SIGNER_$i"
    key="${!name:-}"
    if [[ -z "$key" ]]; then
      fail "$name is unset"
      continue
    fi
    if ! [[ "$key" =~ ^G[A-Z2-7]{55}$ ]]; then
      fail "$name is not a Stellar account address"
      continue
    fi
    if [[ "$key" == "${ADMIN_ADDRESS:-}" ]]; then
      fail "$name equals ADMIN_ADDRESS"
      continue
    fi
    if account_json_for "$key" >/dev/null 2>&1; then
      local signer_balance
      signer_balance="$(native_balance_of "$key" 2>/dev/null || echo 0)"
      if balance_at_least "$signer_balance" "$MIN_BALANCE_XLM"; then
        ok "$name funded with $signer_balance XLM"
      else
        warn "$name has $signer_balance XLM; it needs fees to sign admin transactions"
      fi
    else
      warn "$name account not found on $NETWORK; fund it before it signs"
    fi
    if chain_has_signer "$key" 2>/dev/null; then
      ok "$name is already a signer on the admin account"
    fi
  done

  if [[ -n "${SIGNER_1:-}" && -n "${SIGNER_2:-}" && -n "${SIGNER_3:-}" ]]; then
    local unique
    unique="$(printf '%s\n' "${SIGNERS[@]}" | sort -u | wc -l)"
    if [[ "$unique" -eq 3 ]]; then
      ok "all three signer keys are distinct"
    else
      fail "signer keys are not distinct"
    fi
  fi

  if [[ -f "$STATE_FILE" ]]; then
    local not_before now remaining
    not_before="$(awk -F= '$1 == "finalize_not_before" { print $2 }' "$STATE_FILE" | tail -n 1)"
    now="$(date +%s)"
    if [[ -n "$not_before" ]]; then
      if (( now < not_before )); then
        remaining=$((not_before - now))
        warn "finalize timelock active: ${remaining}s remaining"
      else
        ok "finalize timelock elapsed; 'finalize' is allowed"
      fi
    fi
  else
    warn "no $STATE_FILE (expected only after add-signers)"
  fi

  echo "------------------------------------------------"
  echo "summary: $FAILURES failure(s), $WARNINGS warning(s)"
  (( FAILURES == 0 )) || exit 1
}

stage_add_signers() {
  require_admin_address
  require_signers
  require_stellar_cli
  require_admin_identity

  print_status
  echo
  echo "This grants three signers weight 1 but KEEPS the master key enabled."
  echo "The admin stays single-key controlled until 'finalize'."
  echo "Timelock: $TIMELOCK_SECONDS seconds must pass before 'finalize'."
  echo
  read -r -p "Type 'add signers' to continue: " confirmation
  [[ "$confirmation" == "add signers" ]] || die "aborted"

  local signer
  for signer in "${SIGNERS[@]}"; do
    if chain_has_signer "$signer"; then
      echo "signer $signer already present; skipping"
      continue
    fi
    echo "Adding signer $signer"
    if ! stellar tx new set-options \
      --source-account "$ADMIN_IDENTITY" \
      --network "$NETWORK" \
      --signer "$signer" --signer-weight 1; then
      die "failed to add $signer; fix the failure before continuing"
    fi
    chain_has_signer "$signer" \
      || die "$signer is not visible on $NETWORK yet; re-run to resume"
  done

  local now
  now="$(date +%s)"
  mkdir -p "$(dirname "$STATE_FILE")"
  {
    echo "admin_address=$ADMIN_ADDRESS"
    echo "network=$NETWORK"
    echo "timelock_seconds=$TIMELOCK_SECONDS"
    echo "signers_added_at=$now"
    echo "finalize_not_before=$((now + TIMELOCK_SECONDS))"
  } > "$STATE_FILE"

  echo
  echo "Stage 1 complete. Control is still with the master key."
  echo "Recorded in $STATE_FILE."
  echo "Run 'finalize' no earlier than $(date -u -d "@$((now + TIMELOCK_SECONDS))" 2>/dev/null || echo "$((now + TIMELOCK_SECONDS)) (epoch)")."
  echo "Signers and holders of the master key can review the change during this window."
}

stage_finalize() {
  require_admin_address
  require_signers
  require_stellar_cli
  require_admin_identity
  [[ -f "$STATE_FILE" ]] \
    || die "missing $STATE_FILE; run the 'add-signers' stage first"

  # shellcheck disable=SC1090
  source "$STATE_FILE"
  [[ "$admin_address" == "$ADMIN_ADDRESS" ]] \
    || die "state file belongs to admin $admin_address, not $ADMIN_ADDRESS"

  local now not_before
  now="$(date +%s)"
  not_before="${finalize_not_before:-0}"
  if (( now < not_before )); then
    local remaining=$(( not_before - now ))
    die "timelock still active: ${remaining}s remaining (ends $(date -u -d "@$not_before" 2>/dev/null || echo "$not_before (epoch)"))"
  fi

  local signer
  for signer in "${SIGNERS[@]}"; do
    chain_has_signer "$signer" || die "signer $signer is missing; re-run 'add-signers'"
  done

  echo "All three signers are present and the timelock has elapsed."
  echo "This disables the master key and requires 2 of 3 signatures."
  echo
  read -r -p "Type 'finalize 2-of-3' to continue: " confirmation
  [[ "$confirmation" == "finalize 2-of-3" ]] || die "aborted"

  stellar tx new set-options \
    --source-account "$ADMIN_IDENTITY" \
    --network "$NETWORK" \
    --master-weight 0 \
    --low-threshold 2 \
    --med-threshold 2 \
    --high-threshold 2

  stage_verify
  rm -f "$STATE_FILE"
}

stage_verify() {
  require_admin_address

  # Expected keys are optional: with them the check is exact, without them it
  # asserts the threshold, the disabled master key and a count of three.
  local have_signers=1 i name
  for i in 1 2 3; do
    name="SIGNER_$i"
    [[ -n "${!name:-}" ]] || have_signers=0
  done
  if [[ "$have_signers" -eq 1 ]]; then
    require_signers
  else
    echo "note: SIGNER_1..3 not all set; verifying thresholds and signer count only"
  fi

  local account
  account="$(account_json)" || die "could not read $ADMIN_ADDRESS from $HORIZON"
  printf '%s' "$account" | jq --arg admin "$ADMIN_ADDRESS" '{
    thresholds,
    master_weight: ([.signers[] | select(.key == $admin) | .weight][0] // 0),
    signer_count: (.signers | length),
    signers: [.signers[] | {key, weight, type}]
  }'

  local ok=1 key
  [[ "$(printf '%s' "$account" | jq -r '.thresholds.low_threshold')" == "2" ]] || ok=0
  [[ "$(printf '%s' "$account" | jq -r '.thresholds.med_threshold')" == "2" ]] || ok=0
  [[ "$(printf '%s' "$account" | jq -r '.thresholds.high_threshold')" == "2" ]] || ok=0
  [[ "$(printf '%s' "$account" | jq -r --arg admin "$ADMIN_ADDRESS" \
    '([.signers[] | select(.key == $admin) | .weight][0] // 0)')" == "0" ]] || ok=0
  [[ "$(printf '%s' "$account" | jq -r '.signers | length')" == "3" ]] || ok=0
  if [[ "$have_signers" -eq 1 ]]; then
    for key in "${SIGNERS[@]}"; do
      chain_has_signer "$key" || ok=0
    done
  fi

  if [[ "$ok" -eq 1 ]]; then
    echo "verified: 2-of-3 multisig is active with the master key disabled"
  else
    die "verification failed: expected thresholds 2/2/2, master weight 0, and three signers at weight >= 1"
  fi
}

case "$STAGE" in
  doctor) stage_doctor ;;
  status)
    require_admin_address
    print_status
    ;;
  add-signers) stage_add_signers ;;
  finalize) stage_finalize ;;
  verify) stage_verify ;;
  *)
    die "unknown stage '$STAGE' (expected doctor, status, add-signers, finalize, or verify)"
    ;;
esac
