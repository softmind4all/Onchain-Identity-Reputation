# @stellar-identity/sdk

TypeScript client for the Stellar onchain identity and reputation protocol:
soulbound identity tokens, verifiable credentials, oracle-fed reputation, and a
single aggregator read.

- Soroban Testnet, no hosted service required.
- Entry points: the main client, a browser-safe bundle, a commitment-only helper
  with no Stellar dependency, and the `/browser` selective-disclosure exports.
- Typed clients for identity, credentials (issue/verify/revoke/renew/suspend),
  reputation (quorum/submissions/nonces/provenance/disputes/corrections),
  aggregation, transaction status, event history and selective disclosure.
- Typed reads and writes with an injectable signer (Keypair or Freighter).

## Install

```bash
npm install @stellar-identity/sdk
```

The package targets Node.js 20.9 or newer and modern browsers.

## Configure

Every client takes the same config. Use contract IDs for the deployment you
trust; the current Testnet IDs are listed in the repository
`TESTNET_DEPLOYMENT_EVIDENCE.md`.

```ts
import { IdentityAggregatorClient } from "@stellar-identity/sdk";

const config = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  sourceAccount: "G...", // pays for writes; also used for read simulation
  contracts: {
    soulboundToken: "C...",
    credentialRegistry: "C...",
    reputationScore: "C...",
    identityAggregator: "C...",
  },
};
```

`sourceAccount` must exist on the network. Reads only simulate, so they need no
signature, but Soroban still requires a source account.

## Read

```ts
const aggregator = new IdentityAggregatorClient(config);
const profile = await aggregator.profile("G...");
// { hasSoulbound, reputationScore, credentialCount }

const reputation = new ReputationScoreClient(config);
const score = await reputation.score("G..."); // 0..1000
const signals = await reputation.signals("G...");
```

## Write

Writes sign a prepared transaction and wait for confirmation. The signer is any
object with `publicKey()` and `signTransaction()`; use `KeypairSigner` on a
server and the Freighter adapter in a browser.

```ts
import { KeypairSigner, CredentialRegistryClient } from "@stellar-identity/sdk";
import { Keypair } from "@stellar/stellar-sdk";

const signer = new KeypairSigner(Keypair.fromSecret(process.env.ISSUER_SECRET!));
const registry = new CredentialRegistryClient(config);

await registry.issue(
  signer,
  issuerPublicKey,
  subjectPublicKey,
  "KYC",
  contentHash, // 32 bytes
  Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60
);
```

Only whitelisted issuers can issue. Admin methods (`addIssuer`, `addOracle`,
`setMinOracles`, ...) require the admin signer.

## Browser

```ts
import {
  IdentityAggregatorClient,
  CredentialRegistryClient,
} from "@stellar-identity/sdk/browser";
```

The browser entry exports the same read and write clients but never
`KeypairSigner`, so local key material stays out of the browser bundle. Pass an
object with `publicKey()` and `signTransaction()` that calls Freighter; keep
secrets on the server.

## Lifecycle, history and status

```ts
import {
  SoulboundTokenClient,
  CredentialRegistryClient,
  getTransactionStatus,
  discoverCredentialTypes,
  getAddressHistory,
} from "@stellar-identity/sdk";
```

- `CredentialRegistryClient.renew(signer, issuer, subject, type, newExpiresAt)`
  is original-issuer-only; `suspendIssuer`/`resumeIssuer` are admin-only;
  `credentialStatus(subject, type)` distinguishes `valid`, `expired`,
  `issuer_suspended` and `absent`; `credentialTypes(subject)` lists stored types
  (skips revoked, includes expired).
- `SoulboundTokenClient` exposes `recoveryDelay`, `recovery`, `beginRecovery`,
  `cancelRecovery`, `completeRecovery`. On-chain `begin_recovery` requires both
  admin and new-owner authorization: pass `newOwnerSigner` to `beginRecovery`
  (the SDK signs the new owner's Soroban auth entry), or use the handoff
  methods `prepareBeginRecovery` / `signBeginRecoveryAuth` /
  `submitBeginRecovery` when the new owner signs separately. Signers must
  support `signAuthEntry`; `Keypair`, `KeypairSigner` and the app
  `FreighterSigner` do. See [`docs/DEVELOPER_INTEGRATION_GUIDE.md`](../docs/DEVELOPER_INTEGRATION_GUIDE.md).
- `getTransactionStatus(config, hash)` polls RPC for status/ledger;
  `discoverCredentialTypes` and `getAddressHistory` scan recent contract events.
  The event scan is bounded by the public RPC rolling window (observed ~10,000
  ledgers on SDF Testnet), so treat it as recent activity, not a lifetime ledger.
- `ReputationScoreClient` exposes oracle quorum, nonce, submission, history,
  provenance, `dispute`, `challenge`, `resolveDisputeWithCorrection` and
  `corrections`.

## Selective disclosure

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

Claim commitments are salted Merkle leaves (`oir.sd.v1`); presentations
(`oir.pres.v1`) are bound to a verifier challenge (`oir.chal.v1`) and signed
with SEP-53. The verifier checks Merkle proofs, requirements, single-use/expiry
and on-chain credential validity/commitment hash. The revealed claims and
credential metadata are visible to the verifier: this is **not zero-knowledge**
and the scheme has not been independently reviewed. The in-memory challenge
store is single-process; use a shared atomic store for production verifiers.
See the repository `SELECTIVE_DISCLOSURE_EVIDENCE.md` for the exact preimages,
assumptions and Testnet evidence.

## Credential commitments

The commitment subpath has no Stellar dependency and is safe in any JS runtime:

```ts
import {
  buildCredentialCommitment,
  verifyCredentialCommitment,
} from "@stellar-identity/sdk/commitment";
```

Only the 32-byte hash goes on chain. The document and salt stay off chain; share
them only with a verifier.

## TTL keeper

`extendTtl(signer, ...)` on each client simulates the read to obtain the
ledger-key footprint and submits a signed `extendFootprintTtl` transaction that
extends those entries to at least `extendTo` ledgers (default 100,000). A read
only simulates and extends nothing. See `docs/ttl-keeper.md`.

## Errors

- `simulation failed: ...` — the contract call would fail (bad input, missing
  auth, absent record).
- restore-required — Soroban archived the entry; run the TTL keeper or restore.
- `transaction ... failed` — the write was included and rejected; nothing
  changed.

## Links

- Repository: <https://github.com/softmind4all/Onchain-Identity-Reputation>
- API: `docs/api.md`
- Integration guide: `docs/DEVELOPER_INTEGRATION_GUIDE.md`
- External lending example and evidence: `EXTERNAL_ECOSYSTEM_INTEGRATION.md`, `examples/lending-credit/`
- Lifecycle and security evidence: `IDENTITY_LIFECYCLE_EVIDENCE.md`, `SECURITY_REVIEW_PACKAGE.md`

## Status

Testnet only. The protocol is **not audited**. See `SECURITY.md` before using it
with real value.
