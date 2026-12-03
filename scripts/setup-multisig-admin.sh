#!/usr/bin/env bash
# Configure a Stellar account as a 2-of-3 multisig admin.
#
# Inputs are PUBLIC keys only. The script never prints or stores secrets.
set -euo pipefail

: "${ADMIN_IDENTITY:?set ADMIN_IDENTITY to the existing admin identity}"
: "${SIGNER_1:?set SIGNER_1 to the first signer public key}"
: "${SIGNER_2:?set SIGNER_2 to the second signer public key}"
: "${SIGNER_3:?set SIGNER_3 to the third signer public key}"

NETWORK="${NETWORK:-testnet}"

if [[ "$SIGNER_1" == "$SIGNER_2" || "$SIGNER_1" == "$SIGNER_3" || "$SIGNER_2" == "$SIGNER_3" ]]; then
  echo "signer public keys must be distinct" >&2
  exit 1
fi

echo "This disables the admin master key after adding three signers."
echo "Admin identity: $ADMIN_IDENTITY"
echo "Network:        $NETWORK"
echo "Signers:        $SIGNER_1, $SIGNER_2, $SIGNER_3"
echo
read -r -p "Type 'configure 2-of-3' to continue: " confirmation
if [[ "$confirmation" != "configure 2-of-3" ]]; then
  echo "aborted" >&2
  exit 1
fi

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network "$NETWORK" \
  --signer "$SIGNER_1" --signer-weight 1

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network "$NETWORK" \
  --signer "$SIGNER_2" --signer-weight 1

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network "$NETWORK" \
  --signer "$SIGNER_3" --signer-weight 1

stellar tx new set-options \
  --source-account "$ADMIN_IDENTITY" \
  --network "$NETWORK" \
  --master-weight 0 \
  --low-threshold 2 \
  --med-threshold 2 \
  --high-threshold 2

echo
echo "Multisig configured. Verify with:"
echo "  curl -s https://horizon-${NETWORK}.stellar.org/accounts/\$ADMIN_ADDRESS | jq '{thresholds, signers}'"
echo
echo "Future admin transactions need two signers. Use build-only, sign each"
echo "signature sequentially with stellar tx sign --auto-sign, then tx send."
echo "See docs/multisig-admin.md."
