# Developer reference applications

These are standalone integration examples. Each one imports **only** the built
`@stellar-identity/sdk` package and never imports contract, backend or frontend
internals.

| Example | What it shows | Writes |
|---|---|---|
| [`identity-verifier`](identity-verifier/README.md) | Read identity, credentials, reputation and dispute state for any address | none |
| [`lending-credit`](lending-credit/README.md) | A lender applies an illustrative eligibility policy and rejects stale, disputed or unknown-state scores | none |
| [`dao-governance`](dao-governance/README.md) | A DAO makes a transparent voting eligibility decision against a labelled mock proposal | none |

## Build once

The examples consume the SDK as a built package:

```bash
cd sdk && npm ci && npm run build
```

Then install an example:

```bash
cd examples/lending-credit && npm install
# or
cd examples/dao-governance && npm install
```

## Run against Testnet

All examples are read-only. Pass the four contract IDs and a public source
account. The current Testnet IDs are in
[`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md).

```bash
export SOULBOUND_CONTRACT=CAO5TYTYR7YXLAZWEXDP2NXVHEU3QJYSPC26T7LLEMDNMUP5DAFSQPRY
export CREDENTIAL_CONTRACT=CD6THEE2K3D7ZTALPWV64YQW7CGEYR5XI5GQVUWCGWHTJWX4YRN7PJ7V
export REPUTATION_CONTRACT=CCBXVRYST7U3Z6PIAHHXGE5JNV5MGZV5BW7LYLM4CR4QJGPRHIHCJGT2
export AGGREGATOR_CONTRACT=CCSPV66AF56L6HLZI5QZ6Z2GBFDXNJXYQXKB55GTKYZUB7LLA4S574DE
export STELLAR_SOURCE_ACCOUNT=GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX

cd examples/lending-credit
npm start -- GAPZCRERHI4TXKLSQGRW46DNXX22B6I7CT2QMV5BTDZ5PSPAOHYOTPOX KYC
```

The examples report the real on-chain state. The deployed reputation bytecode
predates ABI v3, so dispute status and signal age are reported as unavailable,
not as safe. The documented subject's last submission is stale, so both policy
examples return `eligible: false` with the exact failed checks.

## Tests

```bash
cd examples/lending-credit && npm test
cd examples/dao-governance && npm test
```

Tests use fake clients for policy logic and a built-SDK surface check. They need
no network and no funded account. CI runs all three examples.
