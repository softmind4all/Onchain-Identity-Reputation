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
#   status         read-only; print the live account state (no CLI required)
#   add-signers    add SIGNER_1..3 and record the timelock start
#   finalize       after the delay, disable the master key and set 2/2/2
#   verify         read-only; assert the final 2-of-3 state
set -euo pipefail

: "${ADMIN_ADDRESS:?set ADMIN_ADDRESS to the admin account public key}"
: "${SIGNER_1:?set SIGNER_1 to the first signer public key}"
: "${SIGNER_2:?set SIGNER_2 to the second signer public key}"
: "${SIGNER_3:?set SIGNER_3 to the third signer public key}"

NETWORK="${NETWORK:-testnet}"
TIMELOCK_SECONDS="${TIMELOCK_SECONDS:-86400}"
STAGE="${1:-status}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_FILE="$ROOT/deployments/admin-multisig.state"
HORIZON="https://horizon-${NETWORK}.stellar.org"

SIGNERS=("$SIGNER_1" "$SIGNER_2" "$SIGNER_3")

die() {
  echo "error: $*" >&2
  exit 1
}

validate_inputs() {
  for key in "${SIGNERS[@]}"; do
    [[ "$key" =~ ^G[A-Z2-7]{55}$ ]] || die "not a Stellar public key: $key"
  done
  [[ "$ADMIN_ADDRESS" =~ ^G[A-Z2-7]{55}$ ]] || die "invalid ADMIN_ADDRESS"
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

stage_add_signers() {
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
  for key in "${SIGNERS[@]}"; do
    chain_has_signer "$key" || ok=0
  done

  if [[ "$ok" -eq 1 ]]; then
    echo "verified: 2-of-3 multisig is active with the master key disabled"
  else
    die "verification failed: expected thresholds 2/2/2, master weight 0, and three signers at weight >= 1"
  fi
}

validate_inputs

case "$STAGE" in
  status) print_status ;;
  add-signers) stage_add_signers ;;
  finalize) stage_finalize ;;
  verify) stage_verify ;;
  *)
    die "unknown stage '$STAGE' (expected status, add-signers, finalize, or verify)"
    ;;
esac
