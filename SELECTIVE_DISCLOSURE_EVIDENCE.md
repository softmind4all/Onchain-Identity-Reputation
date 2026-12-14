# Selective Disclosure Evidence

**Date:** 2026-12-14
**Audit status:** internal engineering verification only; the proof scheme is a
custom hash-based construction and has **not** been independently reviewed.
**Evidence:**

- [`docs/evidence/deployment4-lifecycle-evidence.json`](docs/evidence/deployment4-lifecycle-evidence.json)
  (`steps.selectiveDisclosure`)
- [`docs/evidence/deployment4-browser-e2e.txt`](docs/evidence/deployment4-browser-e2e.txt)
- [`docs/screenshots/deployment4-disclosure-verified.png`](docs/screenshots/deployment4-disclosure-verified.png)
- SDK implementation [`sdk/src/disclosure.ts`](sdk/src/disclosure.ts) and tests
  [`sdk/src/__tests__/disclosure.test.ts`](sdk/src/__tests__/disclosure.test.ts)

## 1. What already existed and what was added

Before this pass the repository had:

- Salted, domain-separated on-chain credential commitments
  (`oir.v1` in `sdk/src/commitment.ts`), which protect against dictionary
  confirmation and linkability of an off-chain document.
- A privacy threat model describing selective disclosure as a proposal only.

Added in this pass:

- A real selective-disclosure proof format (`oir.sd.v1` / presentation
  `oir.pres.v1` / challenge `oir.chal.v1`) implemented in the SDK and exported
  from both root and browser entry points.
- Merkle-tree claim commitments, canonical JSON leaf encoding, per-claim salts,
  reveal selected claims only, verifier requirement checks (`gte`, `lte`, `eq`,
  `in`, etc.), holder signature binding to a verifier challenge, expiry, and
  single-use challenge consumption.
- On-chain binding check: the verifier resolves the credential via the
  credential registry, checks valid/not expired/not suspended and compares the
  computed content hash to the on-chain `contentHash`.
- A browser UI in the external lending example and CLI demonstration in the
  Deployment 4 lifecycle script.

The on-chain contract was **not** changed for selective disclosure; it still
stores an opaque 32-byte `content_hash`. No new contract deployment was required
for this feature beyond Deployment 4 already created from current source.

## 2. Scheme and domain separation

Implemented values (defined in `sdk/src/disclosure.ts`):

- Leaf:
  `sha256("oir.sd.v1" || 0x00 || "leaf" || 0x00 || name || 0x00 || canonicalJson(value) || 0x00 || salt[32])`
- Internal node:
  `sha256("oir.sd.v1" || 0x00 || "node" || 0x00 || left || right)`
- Content hash:
  `sha256("oir.sd.v1" || 0x00 || "cred" || 0x00 || issuer || 0x00 || subject || 0x00 || credentialType || 0x00 || merkleRoot)`
  (the credential `expiresAt` is not part of this preimage; expiry is checked
  from live on-chain state)
- Canonical JSON is deterministic key-sorted serialization; unsupported values
  are rejected.
- Presentation `version: "oir.pres.v1"` includes credential binding
  (`issuer`, `subject`, `credentialType`, `contentHash`), disclosed claims with
  salts and Merkle paths, the challenge, and holder signature.
- Challenge `version: "oir.chal.v1"` includes verifier, purpose, random nonce,
  issuedAt, expiresAt; default TTL is 300 seconds (`DEFAULT_CHALLENGE_TTL_SECONDS`).
- Holder signature is SEP-53 (`Stellar Signed Message`) over the presentation
  signing message, verified against the credential subject address.
- `PresentationVerifier` issues challenges through a `ChallengeStore` and
  consumes them atomically. `InMemoryChallengeStore` is single-process; a
  production verifier needs a shared atomic store cross-replica.
- `createCredentialResolver` queries the on-chain registry and rejects missing,
  expired, suspended-issuer or commitment-mismatched credentials.

### 2.1 Evaluation of established proof formats

This pass implemented a project-defined construction rather than adopting a
standard. A qualitative comparison of established options follows; it is an
engineering assessment from public specifications, not an interoperability test
or formal standards review.

| Approach | How it proves claims | Strengths | Costs / drawbacks for this project | Decision this pass |
|---|---|---|---|---|
| Plain salted-hash / Merkle disclosure (`oir.sd.v1`) | Reveals selected claims and salts; verifier recomputes Merkle root and compares to on-chain `contentHash` | Uses simple SHA-256 primitives, small payloads, deterministic canonical JSON, no new cryptography library, SEP-53 holder binding uses existing Stellar keys | Custom scheme, not standardized; not zero-knowledge; reveals disclosed values; verifier must implement exact canonicalization; no issuer signature over disclosures beyond on-chain hash | Implemented as a working prototype and documented as non-ZK custom code |
| SD-JWT / SD-JWT VC (hash-based disclosure) | Issuer-signed JWT plus per-claim salted disclosures; holder presents selected disclosures; key binding JWT binds presentation to verifier nonce | Widely standardized OAuth/VC format, simple hash disclosure model, mature library ecosystem, clear verifier processing rules | Not ZK (values revealed); introduces JWT/JOSE parsing and issuer key-resolution infrastructure; binding the issuer-signed credential to the on-chain `contentHash` and Stellar SEP-53 holder auth needs adapter design; no interoperability test performed here | Recommended standard direction for hash-based disclosure; not adopted in this pass |
| BBS+ / W3C VC Data Integrity selective disclosure | BBS signature over messages; derived proofs reveal selected messages and can support predicate proofs without revealing values | Standardization track for W3C VCs; unlinkable presentations; predicate proofs possible; issuer-signed credentials | Pairing-based cryptography and BLS12-381 tooling not native to Stellar/Soroban; complex key management and revocation integration; still requires format binding to on-chain registry and external cryptographic review | Not adopted in this pass |
| AnonCreds / CL signatures | Camenisch–Lysyanskaya credentials with zero-knowledge proofs and revocation accumulators | Mature ZK credential model with predicates and revocation in Hyperledger ecosystems | Heavy ecosystem dependency, less aligned with Stellar accounts and existing SEP-53 flow; complex revocation/setup | Not adopted in this pass |
| ZK circuits (Circom/Noir/Groth16/PLONK) for predicates | Prover supplies a zero-knowledge proof of claim predicates and credential commitment | Strongest privacy for predicates (e.g. `kycLevel >= 3` without revealing value); can hide all undisclosed data | Circuit design/audit and trusted setup or transparent-setup tradeoffs; verifier/proving tooling and WASM/on-chain verification costs; overkill for the current demo scope | Not adopted in this pass |

**Conclusion:** for production, migrate to a standardized format rather than
extending `oir.sd.v1` — SD-JWT VC for hash-based disclosure, or BBS+/ZK if
unlinkable predicate proofs are required. Keeping the custom scheme now gives a
working, testable end-to-end flow with explicit limitations, but it should be
treated as a prototype until replaced and independently reviewed.

## 3. Testnet evidence (Deployment 4)

The lifecycle drill created a synthetic holder credential pack off chain with
claims `{kycLevel: 3, country: "US", birthYear: 1990, fullName: "Synthetic Borrower"}`
and per-claim random salts, then built a `oir.sd.v1` commitment whose hash was
stored on chain as the KYC credential `contentHash`
`6b20368a437cf6f1371d30b1f22b67a44adcd1ec2eac6d5c1296a468957da501`. The full
pack and secret salts stayed in `/tmp` and were not committed.

The verifier requested only `kycLevel >= 3` and `country in [US]`. Holder signed
the presentation with SEP-53. Observed results:

| Check | Result |
|---|---|
| Commitment matches on-chain credential | `commitmentMatchesOnChain: true` |
| Valid presentation | `ok: true`, no errors; `disclosedClaims: {country: "US", kycLevel: 3}`; requirements `kycLevel gte` and `country in` satisfied |
| Hidden claims leak | `disclosureLeaksHiddenClaims: false`; `birthYear` and `fullName` absent from presentation/disclosed results |
| Replay same challenge | rejected: `challenge unknown, expired or already used` |
| Tampered disclosed claim | rejected: `invalid holder signature`, `disclosed claims do not share one Merkle root` |
| Missing required claim (`kycLevel` not disclosed) | rejected: `requirement not satisfied: kycLevel gte (claim was not disclosed)` |
| Expired challenge | rejected: `challenge expired` |
| Issuer suspended | verification rejected: `credential is not valid (issuer_suspended)` |
| Issuer resumed | verification valid again |
| On-chain expiry of a credential | resolver uses current expiry; expired credential is not valid |

Browser UI evidence (lending example, mocked Freighter bridge, real Testnet
reads): after challenge issuance and holder signing, the verifier displayed
"Presentation accepted", only `"country": "US"` and `"kycLevel": 3`, and the
Playwright assertions confirmed the page did not contain `birthYear` or
`Synthetic Borrower`. The credential-pack input textarea was cleared before the
screenshot so no synthetic salts remain visible in
[`docs/screenshots/deployment4-disclosure-verified.png`](docs/screenshots/deployment4-disclosure-verified.png).

Real Freighter/Varial 5.54.0 extension evidence (2026-12-14): the holder signed
the `ior.pres.v1` presentation through the extension `sign-message` prompt for
the same synthetic KYC pack and a fresh `oir.chal.v1` challenge. The verifier
displayed "Presentation accepted", verified subject
`GBA2GALITSOSQH3TK3VUGHYDCF7TWCAOYS45ESEULY7JQ5Y6SIPIGDNP`, credential KYC,
`{"country":"US","kycLevel":3}`, `kycLevel gte: satisfied`, and the hidden
`fullName` was absent from the page output. The pack textarea was cleared before
taking `docs/screenshots/deployment4-real-freighter-disclosure.png`; the full
transcript is `docs/evidence/deployment4-real-freighter-extension-flow.txt`.

## 4. Cryptographic assumptions and limitations

1. **No zero-knowledge proof.** The verifier learns the disclosed claim values
   and credential metadata (`issuer`, `subject`, `credentialType`,
   `contentHash`). Undisclosed claims are hidden by cryptographic hashing, not
   by a ZK circuit; the verifier trusts the holder not to reveal them out of
   band. Predicate-only disclosure without revealing a value is not provided
   (for example `kycLevel >= 3` reveals `kycLevel: 3`).
2. **Hash assumptions.** Security relies on SHA-256 collision/second-preimage
   resistance, unpredictable 32-byte salts, and deterministic canonical JSON.
   Merkle path shapes could reveal the number of claims and their positions if
   the leaf ordering is known; claim names for disclosed leaves are revealed by
   design. Hidden claim names are not directly revealed by the path, but small
   credential schemas can be guessed; salts mitigate confirmation.
3. **Holder key compromise.** SEP-53 binds the presentation to the subject
   Stellar account. Anyone who controls that account's signing key can present
   the credential. The holder also holds the credential pack (including all
   salts), so a malicious holder could disclose unrestricted claims to another
   verifier; selective disclosure constrains an honest holder flow, not a
   malicious holder.
4. **Verifier challenge integrity.** Replay protection depends on the verifier
   storing and consuming challenges once. `InMemoryChallengeStore` is not shared
   across processes and does not survive restart. A production verifier must
   use a durable atomic store and bind challenges to verifier identity/purpose.
   The browser demo store is in-memory for the session.
5. **Freshness / expiry.** Challenge TTL defaults to 300 s; clock skew between
   holder and verifier can affect expiry boundaries. Credential expiry is read
   from chain; a stale resolver cache would be unsafe (the provided resolver
   reads live state).
6. **Standardized proof format not adopted.** Section 2.1 records a qualitative
   comparison of SD-JWT/SD-JWT VC, BBS+ / W3C VC Data Integrity, AnonCreds and
   ZK circuits (Circom/Noir). It is not an interoperability test or formal
   standards review, and none of those formats was implemented here. A
   production version should migrate to a standardized format rather than
   extend this custom scheme. No formal verification or external cryptographic
   review of `oir.sd.v1` has been performed.
7. **Content hash preimage compatibility.** `oir.sd.v1` content hash differs
   from `oir.v1` commitment used by earlier examples; the verifier requires the
   on-chain commitment to be built with `buildSelectiveCommitment`. Issuers must
   choose one scheme consistently; the contract only stores 32 bytes and cannot
   tell which scheme was used.
8. **Issuer suspension and on-chain validity are checked by the resolver, not
   enforced by the proof.** A verifier that skips the resolver would accept a
   cryptographically valid but on-chain-invalid presentation. The provided
   `PresentationVerifier` and lending code call the resolver.
9. **PII remains off chain.** The synthetic pack is kept off chain; a real
   deployment must protect the holder pack, salts and API logs. On-chain events
   still reveal issuer/subject/type/timing even when the claim values are not
   disclosed.

## 5. Status matrix

| Item | Implemented | Locally tested | Testnet verified | Independently validated | Not yet completed |
|---|---|---|---|---|---|
| Selective claim disclosure | Yes | Yes (SDK disclosure suite) | Yes (CLI + browser) | No | Standardized proof format selection/adoption (qualitative evaluation in 2.1) |
| Commitment verification against on-chain hash | Yes | Yes | Yes | No | More issuer tooling |
| Challenge nonce / expiry / replay | Yes | Yes | Yes (valid, replay, expired) | No | Shared durable challenge store for multi-instance verifiers |
| Hidden-claim minimization | Yes | Yes (assertions) | Yes (no birthYear/fullName in output) | No | ZK predicate proof without answer value reveal |
| On-chain binding (valid/expired/suspended/commitment) | Yes | Yes | Yes (suspension/resume, expiry, hash match) | No | Contract-level proof verification (currently off-chain verifier) |
| Cryptographic review | No | No | No | No | External cryptography/security review |
| Standard proof format evaluation | Qualitative comparison in 2.1 | N/A | N/A | No | Interoperability prototype and adoption of SD-JWT VC/BBS+ or ZK before production |

## 6. Reproduce

```bash
cd /workspaces/Onchain-Identity-Reputation/sdk
npm run build
npx jest src/__tests__/disclosure.test.ts --runInBand
# from repo root, after building sdk:
cd ../examples/lending-credit && npm test
```

The browser flow is reproducible with `examples/lending-credit/web` Playwright
(see [`EXTERNAL_ECOSYSTEM_INTEGRATION.md`](EXTERNAL_ECOSYSTEM_INTEGRATION.md));
the synthetic credential pack is supplied from `/tmp` and not stored in the
repository.
