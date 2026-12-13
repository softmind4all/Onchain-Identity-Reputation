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
export SOULBOUND_CONTRACT=CC2BB7Y2YDPR7JWM3XRNU53VV6RAW77WW47Y3YGSHIBWLYO5M2YV2YP5
export CREDENTIAL_CONTRACT=CAWAODWSDSIIT33RX3GL3EFY6O4LFXSKESWN5GZKI3KT6EXN2A5LX3TH
export REPUTATION_CONTRACT=CC6WC4KQY5OQSPZPH2XDLA4Q5BOVGKY2W2RFVPNKZVWFX3FEFTPQMPRU
export AGGREGATOR_CONTRACT=CBZCIOGSJ4NPHZJ37TKB6EROJAEFQ6YP362BRHVPS2UI4EW64M257YME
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
