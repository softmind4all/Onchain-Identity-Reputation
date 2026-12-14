# Developer integration guide

This guide is for Stellar application developers integrating identity,
credentials and reputation. It assumes no access to the core team and no
private modules.

## 1. What you get

| Capability | Interface | Read/write |
|---|---|---|
| Identity profile | SDK `IdentityAggregatorClient.profile` / `GET /v1/identity/:address` | read |
| Credential verification | SDK `CredentialRegistryClient.verify`/`get` / `GET /v1/credentials/...` | read |
| Credential issuance | SDK `CredentialRegistryClient.issue` (issuer key) | write |
| Credential revocation | SDK `CredentialRegistryClient.revoke` (issuer or admin key) | write |
| Reputation with explanation | SDK `ReputationScoreClient.score`/`signals` / `GET /v1/reputation/:address` | read |
| Dispute status | SDK `isDisputed`/`dispute` / `GET /v1/disputes/:address` | read |
| Oracle registry and provenance | SDK `oracles`/`oracleProvenance` / `GET /v1/oracles` | read |
| Salted commitment | `@stellar-identity/sdk/commitment` | off-chain |
| Contract addresses and weights | `GET /v1/contracts` | read |
| Credential renewal / issuer suspension | SDK `renew`/`suspendIssuer`/`resumeIssuer` | write (issuer/admin) |
| Identity recovery | SDK `beginRecovery(..., newOwnerSigner)` or `prepareBeginRecovery`/`signBeginRecoveryAuth`/`submitBeginRecovery`; `cancelRecovery`/`completeRecovery` | write (admin; begin is dual-auth) |
| Transaction status / history | SDK `getTransactionStatus`, `discoverCredentialTypes`, `getAddressHistory` | read |
| Salted credential commitment | `@stellar-identity/sdk/commitment` | off-chain |
| Selective credential disclosure | SDK `buildSelectiveCommitment`, `PresentationVerifier`, `verifySelectivePresentation` | off-chain + on-chain resolver |
| SEP-53 login verification | SDK `verifySep53Signature` | off-chain |

Still not available: zero-knowledge predicate proofs, formal credential
schemas/versioning, and standardized selective-disclosure formats (SD-JWT/BBS+).
Do not build product claims on those.

**Recovery dual authorization:** `begin_recovery` on chain requires both admin
and new-owner authorization. The SDK handles this with Soroban auth-entry
signing: `beginRecovery(adminSigner, oldOwner, newOwner, newOwnerSigner)` when
both signers are available, or the handoff sequence when the new owner signs in
another wallet/session:

```ts
const preparedXdr = await soulbound.prepareBeginRecovery(
  adminAddress,
  oldOwner,
  newOwner
);
const signedXdr = await soulbound.signBeginRecoveryAuth(
  preparedXdr,
  newOwnerSigner
);
const result = await soulbound.submitBeginRecovery(adminSigner, signedXdr);
```

A browser signer must implement `signAuthEntry` (the app's `FreighterSigner`
calls Freighter's `signAuthEntry`); a `Keypair` or `KeypairSigner` supports it
out of the box. The contract admin on Deployment 3 is the timelock contract, so
admin authorization there must be scheduled through the timelock rather than
signed directly by an admin wallet.

## 2. Install the SDK

The package is not on a public registry yet. Consume it from the repository:

```bash
git clone https://github.com/softmind4all/Onchain-Identity-Reputation.git
cd Onchain-Identity-Reputation/sdk && npm ci && npm run build
cd ../your-app && npm install ../Onchain-Identity-Reputation/sdk
```

Import the root entry in browsers and Node:

```ts
import {
  IdentityAggregatorClient,
  CredentialRegistryClient,
  ReputationScoreClient,
  KeypairSigner,
} from "@stellar-identity/sdk";
```

Browser bundles must never contain a secret key. Pass a signer backed by
Freighter (see `sdk/src/browser.ts`) and keep server keys on the server.

## 3. Configure

```ts
const config = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount: "G...", // public key; required for simulation
  contracts: {
    soulboundToken: "C...",
    credentialRegistry: "C...",
    reputationScore: "C...",
    identityAggregator: "C...",
  },
};
```

Read contract IDs from configuration, never hardcode them across networks.
`GET /v1/contracts` on the backend deployment returns the same values.

## 4. Read an identity

```ts
const identity = new IdentityAggregatorClient(config);
const profile = await identity.profile(address);
// { hasSoulbound, reputationScore, credentialCount }
```

## 5. Verify a credential

```ts
const registry = new CredentialRegistryClient(config);

if (!(await registry.has(address, "KYC"))) {
  // absent OR revoked: the contract deletes revoked credentials
}

const credential = await registry.get(address, "KYC");
const valid =
  credential.expiresAt === 0n || credential.expiresAt > BigInt(nowSeconds);
```

`verify(address, type)` returns the same expiry decision in one call. It is the
right choice when you only need a boolean; use `get` when you need the issuer or
commitment.

Commitment check (issuer-side or with holder cooperation):

```ts
import { buildCredentialCommitment } from "@stellar-identity/sdk/commitment";

const { commitment, salt } = await buildCredentialCommitment({
  issuer,
  subject,
  credentialType: "KYC",
  expiresAt,
  document: canonicalBytes,
});
// compare `commitment` with credential.contentHash
```

The salt and canonical document stay off-chain. Losing the salt makes the
credential unverifiable; never log it.

## 6. Read and explain reputation

```ts
const reputation = new ReputationScoreClient(config);
const [score, signals, dispute] = await Promise.all([
  reputation.score(address),
  reputation.signals(address),
  reputation.dispute(address),
]);
```

Explainability:

```ts
const WEIGHTS = {
  txVolume: 250, credentialCount: 300, governanceVotes: 150,
  accountAgeDays: 150, defiInteractions: 150,
};
const weighted = Object.entries(WEIGHTS)
  .reduce((sum, [key, weight]) => sum + signals[key] * weight, 0);
const recomputed = Math.min(1000, Math.floor(weighted / 100));
```

Use the returned `score` for decisions; use `recomputed` only for explanation.
`score === 0` is ambiguous: no quorum (`signals.oracleCount < minOracles`) or a
dispute. Always check both before acting.

Dispute reads on the current Testnet bytecode:

```ts
import { ReputationScoreClient } from "@stellar-identity/sdk";

try {
  const dispute = await reputation.dispute(address); // null = not disputed
} catch (error) {
  // Deployed Testnet contract predates disputes:
  // HostError: Error(WasmVm, MissingValue). Treat as "unavailable",
  // never as "not disputed".
}
```

The same pattern applies to newer getters when talking to older bytecode.
Deployment 3 (live hosted services) and Deployment 4 support disputes,
`max_signal_age()`, `oracle_provenance()` and reputation ABI v4.

## 6a. Freshness

The contract stores when oracles last updated a subject. Check it before you
rely on a score:

```ts
const ageSeconds = Math.max(0, Math.floor(Date.now() / 1000) - Number(signals.updatedAt));
const stale = ageSeconds > 7 * 24 * 60 * 60; // the app's default window
```

## 6b. Find credential types and history

Credential ABI v2 on Deployment 3/4 has `credential_types(address)`, which the
SDK exposes as `registry.credentialTypes(address)` (it skips revoked entries
but includes expired entries). When talking to older bytecode or when event
activity is needed, scan recent contract events and confirm candidates with
`has`/`get`:

```ts
import {
  CredentialRegistryClient,
  discoverCredentialTypes,
  getAddressHistory,
} from "@stellar-identity/sdk/browser";

const types = await new CredentialRegistryClient(config).credentialTypes(address);
const candidates = await discoverCredentialTypes(config, address);
// [{ credentialType: "KYC", lastLedger: 6248277, lastEvent: "issued", issuer }]
const history = await getAddressHistory(config, address);
// recent events across soulbound, credential-registry and reputation-score
```

Limits: public SDF Testnet `getEvents` observation on 2026-12-14 returned no
results beyond roughly 10,000 ledgers, despite larger advertised retention. The
default lookback is 10,000 ledgers (cap 100,000). Treat event results as recent
activity candidates, not complete lifetime history, and confirm state with a
read.

## 6c. Selective disclosure

A holder can prove selected claims about a credential without revealing the
remaining claims:

```ts
import {
  buildSelectiveCommitment,
  createChallenge,
  createSelectivePresentation,
  PresentationVerifier,
  InMemoryChallengeStore,
  createCredentialResolver,
  verifySep53Signature,
} from "@stellar-identity/sdk/browser";
```

The issuer builds an `oir.sd.v1` Merkle commitment from salted claim leaves and
stores the resulting 32-byte commitment as the on-chain credential
`content_hash`. The verifier creates an `oir.chal.v1` challenge (nonce, purpose,
expiry), the holder signs an `oir.pres.v1` presentation with SEP-53, and the
verifier checks the Merkle paths, requirements, signature, challenge
single-use/expiry, and live on-chain credential validity/hash. See
[`../SELECTIVE_DISCLOSURE_EVIDENCE.md`](../SELECTIVE_DISCLOSURE_EVIDENCE.md) for
the exact format and limitations (not zero-knowledge; custom scheme; in-memory
challenge store is single-process).

## 6d. Status reads and credential validity

Use `credentialStatus(address, type)` instead of `verify` alone when you need
to distinguish `valid`, `expired`, `issuer_suspended` and `absent`. Use
`getTransactionStatus(config, hash)` to poll a submitted transaction until
confirmed/failed.

## 7. Handle errors

The SDK throws; it does not return zero on failure. Handle at least:

| Error text | Cause | Action |
|---|---|---|
| `simulation requires archived ledger entries to be restored` | TTL elapsed | Operator runs restore/keeper; retry later |
| `credential not found` | `get` on a missing credential | Treat as absent; use `has` first |
| `contract ID is not configured` | Bad config | Fix deployment config |
| `simulation failed: ...` | RPC/contract error | Retry with backoff, then alert |

The HTTP API maps these to stable codes; see `docs/api.md`.

## 8. Use the HTTP API instead of the SDK

If you cannot embed the SDK, call the backend:

```bash
curl https://your-api/v1/identity/G...
curl https://your-api/v1/credentials/G.../KYC
curl https://your-api/v1/reputation/G...
```

Reads need no API key but are rate limited. Writes (`/signals`, `/issuers`,
`/oracles`) require `x-api-key` and should never be called from a browser.

## 9. Reference

- Working samples that import only the published SDK:
  [`examples/identity-verifier`](../examples/identity-verifier/README.md),
  [`examples/lending-credit`](../examples/lending-credit/README.md) (CLI and
  browser lending gateway with Freighter/SEP-53/selective disclosure) and
  [`examples/dao-governance`](../examples/dao-governance/README.md)
- Identity lifecycle evidence: [`IDENTITY_LIFECYCLE_EVIDENCE.md`](../IDENTITY_LIFECYCLE_EVIDENCE.md)
- External integration evidence: [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](../EXTERNAL_ECOSYSTEM_INTEGRATION.md)
- Security review package: [`SECURITY_REVIEW_PACKAGE.md`](../SECURITY_REVIEW_PACKAGE.md)
- API reference: [`docs/api.md`](api.md)
- Architecture and TTL caveats: [`docs/architecture.md`](architecture.md),
  [`docs/ttl-keeper.md`](ttl-keeper.md)
- Testnet contract IDs and known gaps:
  [`TESTNET_DEPLOYMENT_EVIDENCE.md`](../TESTNET_DEPLOYMENT_EVIDENCE.md)

## 10. Current integration risk

The Testnet bytecode predates parts of reputation ABI v3. `version()`,
`max_signal_age()`, `dispute()` and `oracle_provenance()` fail with
`Error(WasmVm, MissingValue)` until the contract is redeployed. Probe once and
label those fields as unavailable; do not report a false "not disputed".

The working examples
[`examples/identity-verifier`](../examples/identity-verifier/README.md),
[`examples/lending-credit`](../examples/lending-credit/README.md) and
[`examples/dao-governance`](../examples/dao-governance/README.md) do this,
including the optional event-based credential discovery. The two policy
examples also show safe handling of an unknown dispute status.

Verify a live address without writing code at
<https://onchain-identity-app.vercel.app/verify>.
