"use client";

import { useState } from "react";
import type {
  DisclosureRequirement,
  PresentationVerifier,
  ProofChallenge,
  SelectivePresentation,
  VerifiedDisclosureResult,
} from "@stellar-identity/sdk/browser";
import {
  DEFAULT_REQUIREMENTS,
  buildPresentationFromPack,
  parseRequirements,
} from "@/lib/disclosure-core";
import { signWalletMessage, type WalletConnection } from "@/lib/freighter";

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function DisclosurePanel({
  wallet,
  verifier,
}: {
  wallet: WalletConnection | null;
  verifier: PresentationVerifier | null;
}) {
  const [packText, setPackText] = useState("");
  const [discloseInput, setDiscloseInput] = useState("kycLevel, country");
  const [requirementsText, setRequirementsText] = useState(
    JSON.stringify(DEFAULT_REQUIREMENTS, null, 2)
  );
  const [challenge, setChallenge] = useState<ProofChallenge | null>(null);
  const [presentation, setPresentation] =
    useState<SelectivePresentation | null>(null);
  const [contentHash, setContentHash] = useState<string | null>(null);
  const [verification, setVerification] =
    useState<VerifiedDisclosureResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function issueChallenge() {
    if (!verifier) {
      setError("Verifier is not configured");
      return;
    }
    setBusy(true);
    setError(null);
    setVerification(null);
    setPresentation(null);
    try {
      const next = await verifier.issueChallenge({ purpose: "lending-kyc" });
      setChallenge(next);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  }

  async function createPresentation() {
    if (!wallet) {
      setError("Connect and authenticate the holder wallet first");
      return;
    }
    if (!challenge) {
      setError("Request a verifier challenge first");
      return;
    }
    setBusy(true);
    setError(null);
    setVerification(null);
    try {
      const disclose = discloseInput
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      const signer = {
        publicKey: () => wallet.address,
        signMessage: (message: string) =>
          signWalletMessage(message, {
            address: wallet.address,
            networkPassphrase: wallet.networkPassphrase,
          }),
      };
      const built = await buildPresentationFromPack({
        packText,
        challenge,
        signer,
        disclose,
      });
      setContentHash(built.contentHash);
      setPresentation(built.presentation);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  }

  async function verifyPresentation() {
    if (!verifier) {
      setError("Verifier is not configured");
      return;
    }
    if (!presentation) {
      setError("Create a presentation first");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const requirements: DisclosureRequirement[] =
        parseRequirements(requirementsText);
      const result = await verifier.verify(presentation, requirements);
      setVerification(result);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="disclosure-heading">
      <h2 id="disclosure-heading">Selective disclosure verification</h2>
      <p className="muted">
        Holder-side flow (off-chain credential pack plus Freighter SEP-53
        signature) and verifier-side flow (single-use challenge, Merkle proof,
        on-chain credential status and predicate checks). Only the claims listed
        below are placed in the presentation shown to the verifier.
      </p>
      {error ? (
        <p role="alert" className="alert">
          {error}
        </p>
      ) : null}

      <h3>1. Verifier issues a challenge</h3>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          onClick={issueChallenge}
          disabled={busy || !verifier}
        >
          Issue challenge
        </button>
      </div>
      {challenge ? <pre>{JSON.stringify(challenge, null, 2)}</pre> : null}

      <h3>2. Holder builds a presentation</h3>
      <label htmlFor="credential-pack">
        Off-chain credential pack JSON (issuer, subject, credentialType, claims,
        32-byte hex salts)
      </label>
      <textarea
        id="credential-pack"
        rows={8}
        value={packText}
        onChange={(event) => setPackText(event.target.value)}
        placeholder={
          '{"issuer":"G...","subject":"G...","credentialType":"KYC","claims":{"kycLevel":2,"country":"US","birthYear":1990},"salts":{"kycLevel":"<64 hex>","country":"<64 hex>","birthYear":"<64 hex>"},"disclose":["kycLevel","country"]}'
        }
      />
      <label htmlFor="disclose-claims">Claims to disclose (comma separated)</label>
      <input
        id="disclose-claims"
        value={discloseInput}
        onChange={(event) => setDiscloseInput(event.target.value)}
      />
      <div className="actions">
        <button
          type="button"
          onClick={createPresentation}
          disabled={busy || !wallet || !challenge}
        >
          {busy ? "Working…" : "Sign & build presentation"}
        </button>
      </div>
      {contentHash ? (
        <p className="muted small">
          Commitment content hash: <span className="mono">{contentHash}</span>
        </p>
      ) : null}
      {presentation ? (
        <details open>
          <summary>Presentation payload (only disclosed claims)</summary>
          <pre>{JSON.stringify(presentation, null, 2)}</pre>
        </details>
      ) : null}

      <h3>3. Verifier checks the presentation</h3>
      <label htmlFor="requirements">Requirements JSON</label>
      <textarea
        id="requirements"
        rows={4}
        value={requirementsText}
        onChange={(event) => setRequirementsText(event.target.value)}
      />
      <div className="actions">
        <button
          type="button"
          onClick={verifyPresentation}
          disabled={busy || !presentation || !verifier}
        >
          {busy ? "Verifying…" : "Verify presentation"}
        </button>
      </div>
      {verification ? (
        <div
          className={`verdict ${verification.ok ? "ok" : "no"}`}
          data-testid="disclosure-verdict"
        >
          <strong>
            {verification.ok
              ? "Presentation accepted"
              : "Presentation rejected"}
          </strong>
          {verification.errors.length > 0 ? (
            <ul>
              {verification.errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
          {verification.subject ? (
            <p className="small">
              Verified subject:{" "}
              <span className="mono">{verification.subject}</span> · credential{" "}
              {verification.credentialType}
            </p>
          ) : null}
          {verification.disclosedClaims ? (
            <div>
              <p className="small">Claims revealed to verifier:</p>
              <pre>
                {JSON.stringify(verification.disclosedClaims, null, 2)}
              </pre>
            </div>
          ) : null}
          {verification.requirementResults ? (
            <ul>
              {verification.requirementResults.map((result, index) => (
                <li key={`${result.claim}-${result.op}-${index}`}>
                  {result.claim} {result.op}:{" "}
                  {result.satisfied ? "satisfied" : "not satisfied"}
                  {result.reason ? ` (${result.reason})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
