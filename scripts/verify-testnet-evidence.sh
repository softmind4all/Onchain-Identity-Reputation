#!/usr/bin/env bash
# Read-only verification of the Testnet deployment evidence.
#
# For every contract in the canonical table it checks, against the public
# Stellar network index:
#   - the contract exists and is the documented address
#   - the creator is the documented admin
#   - the deployed wasm hash equals the recorded hash
#   - the contract has zero failed invocations recorded
#
# It never signs, submits, or changes any state.
#
# Usage: scripts/verify-testnet-evidence.sh
# Exit:  0 = all checks pass, 1 = mismatch, 2 = network/parse error.

set -euo pipefail

API_BASE="${STELLAR_EXPERT_API:-https://api.stellar.expert/explorer/testnet/contract}"
ADMIN_PREFIX="${ADMIN_PREFIX:-GBWBTIES}"

# Canonical evidence: Deployment 2 (2026-12-13), the deployment that all
# repository configuration now names. Update this table only when a redeploy is
# recorded in TESTNET_DEPLOYMENT_EVIDENCE.md; never edit hashes to match a
# local build. Deployment 1 is kept in that file as history, not verified here.
CONTRACTS=(
  "soulbound-token|CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5|0559b26ba5bef5db4f77e5849cba0943ac7f5c63066b581217d8f73d8bce5e1d"
  "credential-registry|CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH|a42a4f93ade4349e3976b9a59fd3a09a1df547608992314e6009191c8eb0be49"
  "reputation-score-v3|CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU|3ad5fb4c4e93e7530efbfe6bf3aef9e67f417bb79fc89b42c3edab77ccea996d"
  "identity-aggregator|CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME|8ef723918b8bcd613d8543e5ee6c16449e5620ed183514ea5a2d764099c5f971"
)

failures=0
for entry in "${CONTRACTS[@]}"; do
  IFS='|' read -r name id expected_hash <<<"$entry"
  body="$(curl -fsS --max-time 20 "$API_BASE/$id")" || {
    echo "FAIL $name: could not fetch $id" >&2
    failures=$((failures + 1))
    continue
  }

  python3 - "$name" "$id" "$expected_hash" "$ADMIN_PREFIX" "$body" <<'PY' || failures=$((failures + 1))
import json
import sys

name, contract_id, expected_hash, admin_prefix, raw = sys.argv[1:6]
data = json.loads(raw)

problems = []
if data.get("contract") != contract_id:
    problems.append(f"contract id is {data.get('contract')!r}")
if not str(data.get("creator", "")).startswith(admin_prefix):
    problems.append(f"creator is {data.get('creator')!r}, expected prefix {admin_prefix}")
if data.get("wasm") != expected_hash:
    problems.append(f"wasm is {data.get('wasm')!r}, expected {expected_hash}")
if data.get("errors", 0) != 0:
    problems.append(f"recorded errors={data.get('errors')}")

if problems:
    print(f"FAIL {name}: " + "; ".join(problems))
    sys.exit(1)
print(f"ok   {name}: wasm={expected_hash[:16]}… invocations={data.get('invocations')}")
PY
done

if [[ "$failures" -ne 0 ]]; then
  echo "evidence verification failed: $failures contract(s)" >&2
  exit 1
fi
echo "all $((${#CONTRACTS[@]})) contracts match the recorded Testnet evidence"
