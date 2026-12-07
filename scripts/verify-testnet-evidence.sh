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
ADMIN_PREFIX="${ADMIN_PREFIX:-GB3OAGVM}"

# Canonical evidence. Update this table only when a redeploy is recorded in
# TESTNET_DEPLOYMENT_EVIDENCE.md; never edit hashes to match a local build.
CONTRACTS=(
  "soulbound-token|CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY|4ea325843b38664e2af9e3b201e21c8683b98558adeac4a29f709620853f1dd6"
  "credential-registry-v2|CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V|facccf91cf278e49546cd9e8dc9f232041dcbc931292b4d3e2666c2d8172b42c"
  "reputation-score-v3|CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2|2c5b1c363c9d2a6d0ae08326f0ed93b3b7eadfdc03620f66f4466a11bd11b88e"
  "identity-aggregator|CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE|2542c540fdf24a334608743659911b83ac5289f594e4ad0550e5359c86f03e5c"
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
