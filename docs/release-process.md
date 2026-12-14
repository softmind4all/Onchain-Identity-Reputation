# Release Process

A repository release is **not** a contract deployment. Contract bytecode on
Testnet changes only through an approved, recorded transaction.

**Prepared status 2026-12-14:** SDK `0.1.0` packs to 27 files and installs from
the tarball; all three entry points load. It is not published: there is no npm
token in this workspace. See `REMAINING_BLOCKERS.md` B-07.

## Versioning

- Repository tags use `vMAJOR.MINOR.PATCH`.
- Each contract exposes its own ABI version where applicable
  (`reputation-score::version()`). Treat the ABI version as a compatibility
  signal, not as a deployment label.
- Deployed bytecode is identified by **wasm hash**, as recorded in
  `TESTNET_DEPLOYMENT_EVIDENCE.md`. If source and deployment differ, the
  evidence file describes what is live.

## Pre-release checklist

1. `make verify` passes on the exact commit.
2. `make evidence` matches the recorded Testnet hashes.
3. `make admin` output is recorded; any change to the admin posture is a
   separate, reviewed transaction.
4. CI is green on the commit, including the security workflows.
5. `CHANGELOG.md` has an entry for the version.
6. No secret, `.env`, key, or seed phrase is present in the diff or history.
7. Documentation counts (tests, contracts, versions) match the run output.

## Tagging

```bash
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

Pushing a tag does not deploy anything. A deployment requires the explicit
runbook in `docs/testnet-deployment.md` and the admin key.

## Post-release

- Record the tag, commit, and CI run in the release notes.
- If contracts were redeployed, update the canonical evidence table and the
  wasm hashes in the same change set.
- Never edit a recorded hash to match a local build; rebuild and redeploy
  instead.
