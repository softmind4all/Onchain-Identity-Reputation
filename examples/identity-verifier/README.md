# Identity verifier example

A standalone integration sample. It imports **only** the published
`@stellar-identity/sdk` package (no backend, no contract internals) and answers
the questions a verifier application needs:

- Does this address hold a soulbound identity token?
- Which credentials does it hold, and are they valid, expired or absent?
- What is its reputation score, and which signals produced it?
- Is the score frozen by a dispute?
- Which oracles supplied the data, and is the quorum configured?

## Setup

The SDK is consumed as a built package, so build it once from the repository
root:

```bash
cd sdk && npm ci && npm run build
cd ../examples/identity-verifier && npm install
```

## Run

```bash
SOULBOUND_CONTRACT=C... \
CREDENTIAL_CONTRACT=C... \
REPUTATION_CONTRACT=C... \
AGGREGATOR_CONTRACT=C... \
STELLAR_SOURCE_ACCOUNT=G... \
npm start -- G... KYC DAO
```

`STELLAR_SOURCE_ACCOUNT` is a public key used for Soroban simulation; reads
never sign or write. Set `SOROBAN_RPC_URL` and `NETWORK_PASSPHRASE` to target a
network other than Testnet. Append credential types after the address; without
them only identity and reputation are read.

Output is JSON on stdout:

```json
{
  "address": "G...",
  "identity": { "hasSoulbound": true, "reputationScore": 445, "credentialCount": 2 },
  "credentials": [
    { "type": "KYC", "status": "valid" }
  ],
  "discoveredTypes": [],
  "reputation": {
    "score": 445,
    "disputed": null,
    "oracleCount": 3,
    "signalAgeSeconds": 3600,
    "stale": false,
    "maxSignalAgeSeconds": 604800,
    "explanation": { "computedFromSignals": 445 }
  }
}
```

`disputed: null` means the deployed contract cannot answer (its bytecode
predates disputes); `false` means answered and not disputed. Credential types
the caller does not name are recovered from recent contract events when the
SDK can see them; the RPC retention window is about 7 days on public Testnet.

Exit codes: `0` report produced, `1` a read failed, `2` usage/configuration
error.

## What this example deliberately does not do

- It does not write to any contract (issuance and revocation are issuer
  actions with their own keys).
- It does not verify selective-disclosure or zero-knowledge proofs; those are
  not implemented in the protocol yet.
- `status: "absent"` covers both "never issued" and "revoked": the contract
  deletes revoked credentials, and revocation history is only available from
  events.

## Tests

```bash
npm test
```

`test/report.test.mjs` exercises the report logic with fake clients, and
`test/sdk-surface.test.mjs` imports the built package and asserts the public
client surface it depends on. Neither test needs a network or a funded account.

## Explainability

`status` is derived locally from `expiresAt` against the current time. The
explanation recomputes the protocol formula
`min(1000, floor(sum(signal * weight) / 100))` with the published weights
(`250, 300, 150, 150, 150`); the returned `score` is always the contract value,
never the local recomputation.
