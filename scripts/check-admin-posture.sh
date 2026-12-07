#!/usr/bin/env bash
# Read-only check of the live Testnet admin account's signing posture.
#
# This never signs, submits, or rotates anything. It exists so a reviewer can
# verify the multisig/timelock migration instead of trusting a document.
#
# Usage:
#   scripts/check-admin-posture.sh                  # print posture
#   scripts/check-admin-posture.sh --require 2      # fail unless >=2 signers and high threshold
#
# Exit codes: 0 = posture meets the requested requirement (or none requested),
#             1 = requirement not met, 2 = usage/network/parse error.

set -euo pipefail

ADMIN="${ADMIN_ADDRESS:-GB3OAGVM32K675MRT2VIUDJ2C7WNRG7ITW3V7WBXIT5L5UIUSWMQINDY}"
HORIZON="${HORIZON_URL:-https://horizon-testnet.stellar.org}"
REQUIRE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --require)
      REQUIRE="${2:-}"
      [[ "$REQUIRE" =~ ^[0-9]+$ ]] || { echo "usage: $0 [--require N]" >&2; exit 2; }
      shift 2
      ;;
    -h|--help)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      echo "unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

json="$(curl -fsS --max-time 20 "$HORIZON/accounts/$ADMIN")" || {
  echo "error: could not fetch $ADMIN from $HORIZON" >&2
  exit 2
}

python3 - "$json" "$REQUIRE" <<'PY'
import json
import sys

account = json.loads(sys.argv[1])
required = int(sys.argv[2])
signers = account.get("signers", [])
thresholds = account.get("thresholds", {})

print(f"admin:      {account.get('account_id')}")
print(f"signers:    {len(signers)}")
for signer in signers:
    print(f"  - {signer.get('key')}  weight={signer.get('weight')}")
print(
    "thresholds: "
    f"low={thresholds.get('low_threshold')} "
    f"med={thresholds.get('med_threshold')} "
    f"high={thresholds.get('high_threshold')}"
)

if required == 0:
    print("result:     informational (no requirement requested)")
    sys.exit(0)

total_weight = sum(int(s.get("weight", 0)) for s in signers)
high = int(thresholds.get("high_threshold", 0))
ok = len(signers) >= required and high >= required
print(
    f"result:     {'PASS' if ok else 'FAIL'} "
    f"(need >= {required} signers and high threshold >= {required}; "
    f"observed {len(signers)} signers, high={high}, total_weight={total_weight})"
)
sys.exit(0 if ok else 1)
PY
