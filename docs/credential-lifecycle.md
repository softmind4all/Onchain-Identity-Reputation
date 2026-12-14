# Credential lifecycle: renewal and issuer suspension

Status: **implemented and deployed on Deployment 3 and Deployment 4.**
Deployment 3 (live hosted services) and the Deployment 4 validation deployment
run credential ABI v2 with renewal and issuer suspension. Live evidence is in
[`IDENTITY_LIFECYCLE_EVIDENCE.md`](../IDENTITY_LIFECYCLE_EVIDENCE.md) and
[`docs/evidence/deployment4-lifecycle-evidence.json`](evidence/deployment4-lifecycle-evidence.json).

## Renewal

`renew(issuer, subject, credential_type, new_expires_at)`

- Only the issuer that created the credential may renew it.
- The issuer must still be whitelisted and must not be suspended.
- `new_expires_at == 0` means no expiry. A non-zero value must be in the future.
- The credential keeps its `issued_at` and content hash; only the expiry changes.
- A renewed credential counts as active again.

This closes the gap where an expired credential had to be re-issued, which could
change the content hash and the issuer.

## Issuer suspension

`suspend_issuer(issuer)` and `resume_issuer(issuer)`, admin only.

- A suspended issuer cannot issue or renew.
- Its existing credentials verify as invalid (`verify` returns false).
- `credential_count` excludes credentials from a suspended issuer.
- Resuming restores the previous state of those credentials; the data is not
  deleted.

Suspension is different from `remove_issuer`: removal only stops new issuance
and leaves existing credentials valid. Suspension stops both until resumed.

## SDK

`CredentialRegistryClient.renew`, `suspendIssuer`, `resumeIssuer` and
`isSuspended`.

## Not covered

- Revocation remains available to the issuer and the admin.
- There is no event-based index of suspensions; read `is_suspended`.
- Deployment 3 and Deployment 4 have these methods (ABI v2). Older deployments (1 and 2) do not.
- When the reputation contract is bound to the credential registry (`set_credential_registry`; deployed with reputation ABI v4 on Deployment 4, while live Deployment 3 runs reputation v3 without the binding), `score()` and `signals()` call `credential_count` live, so suspension/resume, expiry and revocation change the credential signal and score immediately without an oracle resubmission (Deployment 4 observed 727 → 700 → 727 with oracle `updatedAt` unchanged). If no registry is bound, only the oracle-submitted credential signal applies and an oracle must resubmit.
