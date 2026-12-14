import {
  toCredential,
  toDispute,
  toIdentityProfile,
  toOracleProvenance,
  toRecoveryRequest,
  toSignals,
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
});
