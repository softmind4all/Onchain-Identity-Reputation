# Privacy Threat Model

**Date:** 2026-12-07, updated 2026-12-14
**Scope:** on-chain data written by `soulbound-token` and
`credential-registry`, the `identity-aggregator` read surface, the SDK, the
oracle backend, the Next.js frontend, and the external lending example.

This document describes what the system leaks today. It is a design-level
threat model, not an independent privacy audit. No zero-knowledge proof system
is implemented. A hash-based selective-disclosure scheme (`oir.sd.v1`) is now
implemented in the SDK; it reveals disclosed claim values and credential
metadata and is not a ZK predicate proof. See
[`../SELECTIVE_DISCLOSURE_EVIDENCE.md`](../SELECTIVE_DISCLOSURE_EVIDENCE.md).

---

## 1. What is public by construction

Soroban contract storage is not private. Every write is observable by anyone
who can query the ledger, and every read is a simulation anyone can replay.
Assume an adversary has full, permanent, indexed access to:

| Data | Written by | Permanence |
|---|---|---|
| Soulbound token `uri` + `issued_at`, keyed by owner address | `soulbound-token::mint` | Until revoked; also in `mint` event |
| Credential `(subject, credential_type)` → `issuer`, 32-byte `content_hash`, `issued_at`, `expires_at` | `credential-registry::issue` | Until revoked or expiry |
| Issuer allow-list membership and its changes | `add_issuer` / `remove_issuer` | Events are permanent |
| Oracle submissions (normalized signals, `updated_at`) | `reputation-score::submit_signals` | Until replaced/removed |
| Aggregated profile | `identity-aggregator::profile` (derived) | Derived; no new write |
| Admin addresses and rotations | all contracts | Events are permanent |

Ledger events are the key point: a `revoke` does not erase the earlier `mint`
or `issue` event. **Revocation does not provide erasure.** It only changes the
current on-chain state.

---

## 2. Credential content hash and predictable-document attacks

`credential-registry` stores `content_hash`, documented as "SHA-256 of the
off-chain credential document". The contract enforces a 32-byte length but
nothing about the hash's preimage or domain.

Consequences:

1. **Dictionary / known-document confirmation.** If the off-chain document is
   predictable (for example a fixed schema such as
   `{"name":"Alice","country":"US","dob":"1990-01-01"}`), anyone can hash
   candidate documents and match `content_hash` on chain. That converts an
   opaque commitment into a confirmation oracle for the underlying attributes.
2. **No salt means no per-credential randomness.** Two subjects with the same
   document produce the same on-chain hash, so the ledger leaks
   **linkability**: an observer can tell that two addresses hold the same
   credential content without knowing what it is.
3. **No domain separation.** Nothing binds the hash to the credential type,
   issuer, subject, or a schema version. A hash from one context can be
   replayed as evidence in another.

### Mitigation that does not require a contract redeploy

The contract only requires 32 bytes; it does not require the value to be a bare
SHA-256. Issuers SHOULD compute a **salted, domain-separated commitment** and
store that instead:

```text
commitment = SHA-256(
  "oir.v1" || 0x00 ||
  issuer_address || 0x00 ||
  subject_address || 0x00 ||
  credential_type_utf8 || 0x00 ||
  expires_at_u64_be || 0x00 ||
  32_random_bytes_salt || 0x00 ||
  canonical_document_bytes
)
```

- The 32-byte salt MUST be generated with a CSPRNG and kept with the
  off-chain document; it is what defeats dictionary confirmation and
  cross-subject linkability.
- Binding `issuer`, `subject`, `type`, and `expiry` gives domain separation, so
  the same document under different contexts produces a different commitment.
- The verifier recomputes the commitment from the disclosed document plus the
  salt. The salt is part of the selective-disclosure payload.

Caveat: an issuer-controlled salt is **not** a zero-knowledge proof. The
verifier still learns the document. Salting only prevents third parties from
grinding the on-chain hash. It does not enable proving a predicate without
revealing the document.

A future contract version SHOULD store `commitment_version` and an explicit
`salt_commitment` field, and MUST document the exact preimage encoding so
independent verifiers agree.

### SDK helper (implemented 2026-12-07)

`@stellar-identity/sdk` (and `/browser`) now export the commitment scheme:

```ts
import {
  buildCredentialCommitment,
  verifyCredentialCommitment,
  encodeCommitmentPreimage,
  generateSalt,
} from "@stellar-identity/sdk/browser";

const { commitment, salt } = await buildCredentialCommitment({
  issuer,            // G... issuer address
  subject,           // G... subject address
  credentialType,    // e.g. "KYC"
  expiresAt,         // seconds; 0 = no expiry
  document,          // Uint8Array of canonical bytes, or a UTF-8 string
});

await credentials.issue(signer, issuer, subject, credentialType, commitment, expiresAt);
// Persist `salt` with the off-chain document. Never write it on chain.
```

`verifyCredentialCommitment({ ...input, salt }, onChainHash)` recomputes and
compares in constant time. `encodeCommitmentPreimage()` exposes the exact bytes
so an independent verifier can reproduce the value without this library.

The helper uses `globalThis.crypto.subtle`, so it runs in browsers and Node 20+
and adds no Node-only crypto to the browser bundle. It does **not** change the
contract: the on-chain value is still an opaque 32-byte `content_hash`, and an
issuer that keeps sending `SHA-256(document)` remains vulnerable.

---

## 3. Off-chain document storage

- The soulbound `uri` points to a DID document / IPFS object. That object is
  as public as its gateway. An IPFS CID is content-addressed and immutable:
  if the document is ever published, the link cannot be revoked, only the
  on-chain pointer.
- Recommended: store the document encrypted at rest, publish only a
  ciphertext URI, and distribute the decryption key through a selective
  disclosure channel. Never put PII in the URI itself or in the CID's
  accompanying metadata.
- Do not assume deleting an on-chain token deletes the document. It does not.

---

## 4. Identity correlation

The system is a **linkability engine by design**: one address can hold a token
plus several typed credentials plus one reputation score, all joined by the
subject address. Addresses are the correlation key.

Attack sketches:

| Attack | What the adversary learns | Notes |
|---|---|---|
| Chain analysis | All credentials and score for one address | Public reads, no auth |
| Issuer graph | Which issuer certified which subject and when | `issue` event carries subject, type, issuer |
| Timing correlation | Credentials issued in the same ledger by the same issuer are likely the same onboarding batch | `issued_at` + ledger timestamps |
| Public profile scraping | `profile(address)` is unauthenticated and cheap to simulate | Rate limiting is not identity |
| Token ↔ credential join | Token `uri` and credential `subject` share an address | Inherent to the aggregator model |

Mitigations available today:

- Use a dedicated address per identity context where the product allows it.
  This conflicts with the "one portable identity" goal; it is a product
  decision, not a bug.
- Do not publish a directory of addresses. `GET /signals/:address` and the
  aggregator are enumeration surfaces; treat them as such.
- Avoid storing free-form PII in `credential_type`; types are public and
  unencrypted.

---

## 5. Public profile exposure

`identity-aggregator::profile(subject)` returns `has_soulbound`,
`reputation_score`, and `credential_count`. Each is a small integer, so
`profile` is a low-bandwidth but high-signal oracle: an observer can poll an
address and watch reputation change, credentials appear/disappear, and
revocation happen. There is no access control and no way to make a single
subject unreadable without making all subjects unreadable.

The frontend compounds this: `IdentityDashboard` renders the connected
address, profile, and per-signal breakdown. It does not cache profiles
server-side, but any deployment that logs request paths should treat
`/signals/:address` as personal data.

---

## 6. Revocation

- Credential `revoke` removes the current credential and the subject-type index
  entry, but the historical `issue` and `revoke` events remain. Revocation is
  a state change, not erasure.
- Token `revoke` removes the token record. The `mint` event still names the
  owner and the ledger still records the transaction. Off-chain documents are
  unaffected.
- Reputation is **not** recomputed on revocation. A revoked credential does not
  lower the score until an oracle submits fresh signals (and even then, the
  backend recomputes from the current credential count). This is both a
  freshness and a privacy issue: the score can keep asserting a credential
  that no longer exists.
- Removing an oracle deletes that oracle's stored submissions, but the
  `update` events it emitted remain.

---

## 7. Selective disclosure (implemented, hash-based)

Today, public on-chain reads remain all-or-nothing: the subject address reveals
token status, credential count, and score. Off-chain presentations can now
disclose only selected credential claims without exposing other claims:

Implemented in `sdk/src/disclosure.ts` (2026-12-14):

1. **Selective claim disclosure.** Credential claims are committed as a Merkle
   tree of salted canonical-JSON leaves (`oir.sd.v1`). The root is bound into a
   domain-separated content hash with issuer, subject and credential type; that
   hash is stored on chain as the 32-byte `content_hash`. A holder reveals only
   chosen claims with salts and Merkle paths.
2. **Holder-bound presentation.** Presentation `oir.pres.v1` is signed with
   SEP-53 by the subject account and bound to a verifier challenge
   (`oir.chal.v1`, random nonce, purpose, expiry, default 300 s). Challenges are
   single-use via a `ChallengeStore` (`InMemoryChallengeStore` is single-process).
3. **On-chain validity binding.** The verifier resolves the credential through
   the registry and rejects absent, expired, suspended-issuer or
   commitment-mismatched credentials. Requirement checks support comparisons and
   membership without requiring unrelated claims.
4. **No hidden-claim leak in output.** The verifier returns disclosed claims
   only; the Deployment 4 drill confirmed `birthYear` and `fullName` were not in
   the accepted presentation while `country` and `kycLevel` were.

Limitations (do not oversell):

- **Not zero-knowledge.** Disclosed values (for example `kycLevel: 3`) are
  revealed to the verifier. Undisclosed claims rely on cryptographic hashing and
  holder honesty, not a ZK circuit. There is no predicate-only proof.
- **Custom scheme.** `oir.sd.v1` has not been formally verified or externally
  reviewed; a production system should evaluate established formats (SD-JWT,
  BBS+/W3C VC, AnonCreds) or a reviewed ZK circuit.
- **Linkability remains.** Presentations reveal `issuer`, `subject`,
  `credentialType` and `contentHash` unless a future design adds per-verifier
  pseudonyms/unlinkable credentials. Two verifiers can correlate by subject.
- **Verifier challenge durability.** In-memory challenge store is not shared
  across processes and resets on restart; production needs a durable atomic
  store.
- **Resolver is mandatory.** Skipping the on-chain validity/hash resolver would
  accept stale/suspended credentials; provided verifier code calls it.

Still proposed (not implemented): zero-knowledge predicate proofs over the
credential/reputation set, unlinkable per-verifier pseudonyms, and a contract
verification hook. Any contract-side ZK integration must be a new contract or
entry point and must not silently change `profile`.

---

## 8. Threat summary

| ID | Threat | Severity | Status |
|---|---|---|---|
| PR-1 | Unsalted, un-domain-separated content hash enables dictionary confirmation and cross-subject linkability | **High** | Open; mitigation is an issuer-side commitment scheme (section 2), needs a documented contract upgrade to enforce |
| PR-2 | Revocation is not erasure; events and historical documents persist | Medium | Inherent to public ledgers; must be documented to users |
| PR-3 | Public profile/`/signals` enumeration enables correlation and monitoring | Medium | Open; rate limiting only slows it |
| PR-4 | Reputation stale after credential revocation, asserting a credential that no longer exists | Medium | Open; needs oracle re-submission policy or a freshness window |
| PR-5 | Free-form `credential_type` can carry PII into permanent, public storage | Medium | Open; must be prevented operationally |
| PR-6 | IPFS/DID documents are immutable once published | Medium | Open; encrypt documents, publish ciphertext only |
| PR-7 | Selective disclosure implemented (`oir.sd.v1`) but not ZK; custom scheme un-reviewed; metadata still linkable | Medium | Partially mitigated; limitations documented in `SELECTIVE_DISCLOSURE_EVIDENCE.md` |
| PR-8 | Issuer and credential timing metadata enables onboarding-batch correlation | Low | Open |
| PR-9 | Backend logs may retain addresses and signals | Low | Open; define retention |

---

## 9. Privacy requirements before Mainnet

- [ ] Issuers use a salted, domain-separated commitment (section 2) and the
      preimage format is published and versioned.
- [ ] A documented policy states that revocation is not erasure.
- [ ] `credential_type` is validated against a fixed allow-list so it cannot
      carry PII.
- [ ] Backend access logs have a defined retention period and redact addresses
      where possible.
- [x] Hash-based selective disclosure implemented and documented (`oir.sd.v1`); still needs independent cryptographic review and a decision on a standardized format.
- [ ] A zero-knowledge predicate design is reviewed before being implemented.
- [ ] Users are told, in the UI, which facts become public when they register.
