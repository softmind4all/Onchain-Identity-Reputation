import {
  toCorrection,
  toCredential,
  toDispute,
  toIdentityProfile,
  toOracleProvenance,
  toRecoveryRequest,
  toScoreUpdate,
  toSignals,
  toSubmission,
  toTokenData,
} from "../convert";

describe("value conversion", () => {
  it("converts token data", () => {
    const token = toTokenData({ uri: "ipfs://Qm", issued_at: 42n });
    expect(token).toEqual({ uri: "ipfs://Qm", issuedAt: 42n });
  });

  it("converts credential data including bytes", () => {
    const credential = toCredential({
      issuer: "GISSUER",
      subject: "GSUBJECT",
      credential_type: "KYC",
      content_hash: new Uint8Array(32).fill(7),
      issued_at: 10n,
      expires_at: 0n,
    });
    expect(credential.issuer).toBe("GISSUER");
    expect(credential.credentialType).toBe("KYC");
    expect(credential.contentHash).toHaveLength(32);
    expect(credential.contentHash[0]).toBe(7);
    expect(credential.expiresAt).toBe(0n);
  });

  it("accepts a hex string content hash", () => {
    const credential = toCredential({
      content_hash: "00ff",
    });
    expect(Array.from(credential.contentHash)).toEqual([0, 255]);
  });

  it("converts signal breakdown", () => {
    const signals = toSignals({
      tx_volume: 100,
      credential_count: 50,
      governance_votes: 10,
      account_age_days: 75,
      defi_interactions: 25,
      updated_at: 1234n,
      oracle_count: 3,
    });
    expect(signals).toEqual({
      txVolume: 100,
      credentialCount: 50,
      governanceVotes: 10,
      accountAgeDays: 75,
      defiInteractions: 25,
      updatedAt: 1234n,
      oracleCount: 3,
    });
  });

  it("converts oracle provenance", () => {
    const record = toOracleProvenance({
      name: "Acme Oracle",
      url: "https://example.org/oracles/acme",
      recorded_at: 99n,
    });
    expect(record).toEqual({
      name: "Acme Oracle",
      url: "https://example.org/oracles/acme",
      recordedAt: 99n,
    });
  });

  it("converts an open dispute", () => {
    const dispute = toDispute({
      challenger: "GCHALLENGER",
      opened_at: 77n,
    });
    expect(dispute).toEqual({ challenger: "GCHALLENGER", openedAt: 77n });
  });

  it("defaults missing dispute fields defensively", () => {
    expect(toDispute(null)).toEqual({ challenger: "", openedAt: 0n });
    expect(toOracleProvenance(undefined)).toEqual({
      name: "",
      url: "",
      recordedAt: 0n,
    });
  });

  it("converts a recovery request", () => {
    const request = toRecoveryRequest({
      new_owner: "GNEW",
      requested_at: 10n,
      executable_at: 20n,
    });
    expect(request).toEqual({
      newOwner: "GNEW",
      requestedAt: 10n,
      executableAt: 20n,
    });
  });

  it("defaults missing recovery fields defensively", () => {
    expect(toRecoveryRequest(null)).toEqual({
      newOwner: "",
      requestedAt: 0n,
      executableAt: 0n,
    });
  });

  it("converts an identity profile", () => {
    const profile = toIdentityProfile({
      subject: "GSUBJECT",
      has_soulbound: true,
      reputation_score: 662,
      credential_count: 1,
    });
    expect(profile).toEqual({
      subject: "GSUBJECT",
      hasSoulbound: true,
      reputationScore: 662,
      credentialCount: 1,
    });
  });

  it("converts submissions, score updates, corrections and fallbacks", () => {
    const hash = new Uint8Array(32).fill(3);
    expect(
      toSubmission({
        tx_volume: 10,
        credential_count: 2,
        governance_votes: 1,
        account_age_days: 100,
        defi_interactions: 5,
        updated_at: 50n,
        nonce: 7n,
        evidence_hash: hash,
        evidence_uri: "urn:sha256:abc",
      })
    ).toEqual({
      txVolume: 10,
      credentialCount: 2,
      governanceVotes: 1,
      accountAgeDays: 100,
      defiInteractions: 5,
      updatedAt: 50n,
      nonce: 7n,
      evidenceHash: hash,
      evidenceUri: "urn:sha256:abc",
    });
    expect(
      toScoreUpdate({
        oracle: "GORACLE",
        nonce: 2n,
        submitted_score: 700,
        aggregate_score: 650,
        updated_at: 9n,
      })
    ).toEqual({
      oracle: "GORACLE",
      nonce: 2n,
      submittedScore: 700,
      aggregateScore: 650,
      updatedAt: 9n,
    });
    expect(
      toCorrection({
        resolver: "GADMIN",
        reason: "bad oracle",
        evidence_hash: "00ff",
        clear_signals: true,
        resolved_at: 3n,
        prior_score: 700,
        new_score: 400,
      })
    ).toEqual({
      resolver: "GADMIN",
      reason: "bad oracle",
      evidenceHash: new Uint8Array([0, 255]),
      clearSignals: true,
      resolvedAt: 3n,
      priorScore: 700,
      newScore: 400,
    });
    expect(toCorrection(null)).toEqual({
      resolver: "",
      reason: "",
      evidenceHash: new Uint8Array(),
      clearSignals: false,
      resolvedAt: 0n,
      priorScore: 0,
      newScore: 0,
    });
    expect(toSubmission(null)).toEqual({
      txVolume: 0,
      credentialCount: 0,
      governanceVotes: 0,
      accountAgeDays: 0,
      defiInteractions: 0,
      updatedAt: 0n,
      nonce: 0n,
      evidenceHash: new Uint8Array(),
      evidenceUri: "",
    });
    expect(toScoreUpdate(null)).toEqual({
      oracle: "",
      nonce: 0n,
      submittedScore: 0,
      aggregateScore: 0,
      updatedAt: 0n,
    });
    expect(toCredential({ content_hash: [1, 2] }).contentHash).toEqual(
      new Uint8Array([1, 2])
    );
    expect(toCredential({ content_hash: "plain" }).contentHash[0]).toBe(112);
    expect(toCredential({ content_hash: 12 }).contentHash).toEqual(
      new Uint8Array()
    );
    expect(
      toSignals({
        txVolume: 1,
        credentialCount: 2,
        governanceVotes: 3,
        accountAgeDays: 4,
        defiInteractions: 5,
        updatedAt: 6,
        oracleCount: 7,
      }).oracleCount
    ).toBe(7);
    expect(toTokenData({ issue_at: 1 }).issuedAt).toBe(0n);
  });
});
