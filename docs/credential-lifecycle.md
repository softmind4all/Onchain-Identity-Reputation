# Credential lifecycle: renewal and issuer suspension

Status: **implemented in source; not deployed.** The `credential-registry`
contract now supports renewal and issuer suspension with tests. Deployment 2
runs the old bytecode, so the live site cannot use these methods yet.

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
- The deployed contract does not have these methods. A redeploy is required.
