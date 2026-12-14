# @stellar-identity/sdk

TypeScript client for the Stellar onchain identity and reputation protocol:
soulbound identity tokens, verifiable credentials, oracle-fed reputation, and a
single aggregator read.

- Soroban Testnet, no hosted service required.
- Three entry points: the main client, a browser bundle, and a commitment-only
  helper with no Stellar dependency.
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

`extendTtl(signer, ...)` on each client submits a real transaction that extends
the stored entry's TTL. A read only simulates and extends nothing. See
`docs/ttl-keeper.md`.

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

## Status

Testnet only. The protocol is **not audited**. See `SECURITY.md` before using it
with real value.
