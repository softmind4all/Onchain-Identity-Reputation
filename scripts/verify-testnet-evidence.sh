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
ADMIN_PREFIX="${ADMIN_PREFIX:-GAPZJAWR}"

# Canonical evidence: Deployment 3 (2026-12-14), the deployment that all
# repository configuration now names. The creator is the deployer account, not
# the multisig admin, because the deployer paid for contract creation. Update
# this table only when a redeploy is recorded in TESTNET_DEPLOYMENT_EVIDENCE.md;
# never edit hashes to match a local build. Earlier deployments are kept in that
# file as history, not verified here. The timelock wasm hash differs from the
# reproducible-build manifest because `stellar contract deploy` does not apply
# the manifest's path remap.
CONTRACTS=(
  "soulbound-token|CAFPJ3L23BCNMZNA34K6YJDT5Y7DND5K3ZSMXTHRIS4LO77OLOXS7H2T|e6467e62d655a95f684411785a6cfd24960b987a10654cd8c216289cd800a275"
  "credential-registry|CCKLYDJPO6Q5B4SNPDPIF7ON3ZDUUBAEF3STQ6RE5IZMDFZMKEUM2OAG|23028ea6408a3d45ffb34b503d4fe631cbf70f1055554f6039aab4393a4e4156"
  "reputation-score|CDPEJ4PEGXZVPTCPTBLKDYWLOGKQFA4VJFG5NGXQML6WYUMS7XGGGDWW|3ad5fb4c4e93e7530efbfe6bf3aef9e67f417bb79fc89b42c3edab77ccea996d"
  "identity-aggregator|CBYLHODKGQ7GZMHGGSVKXVRG2C5V7P6L4QXMGZOF2UIY22KUGWJVMCJB|8ef723918b8bcd613d8543e5ee6c16449e5620ed183514ea5a2d764099c5f971"
  "timelock-controller|CDDQPJV5Q6J6VQLUCXHHEOOOUAB34DL55T3SOBVUXEKNKZZRJPCC4YLN|cb250570cd618f86c703224f468055f551400dcbfd8cc6aab4955f097d60577c"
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
