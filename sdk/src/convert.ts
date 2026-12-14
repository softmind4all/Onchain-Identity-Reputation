import type {
  Correction,
  Credential,
  Dispute,
  IdentityProfile,
  OracleProvenance,
  RecoveryRequest,
  ScoreUpdate,
  Signals,
  Submission,
  TokenData,
} from "./types";

function toNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

function toBigInt(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  return BigInt((value as string | number | undefined) ?? 0);
}

function toBytes(value: unknown): Uint8Array {
  if (value == null) return new Uint8Array();
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value === "string") {
    const hex = value.startsWith("0x") ? value.slice(2) : value;
    if (hex.length % 2 === 0 && /^[0-9a-f]*$/i.test(hex)) {
      const out = new Uint8Array(hex.length / 2);
      for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      }
      return out;
    }
    return Uint8Array.from(value, (char) => char.charCodeAt(0));
  }
  return new Uint8Array();
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === "object"
    ? (raw as Record<string, unknown>)
    : {};
}

export function toRecoveryRequest(input: unknown): RecoveryRequest {
  const r = asRecord(input);
  return {
    newOwner: String(r?.new_owner ?? r?.newOwner ?? ""),
    requestedAt: toBigInt(r?.requested_at ?? r?.requestedAt),
    executableAt: toBigInt(r?.executable_at ?? r?.executableAt),
  };
}

export function toTokenData(input: unknown): TokenData {
  const r = asRecord(input);
  return {
    uri: String(r?.uri ?? ""),
    issuedAt: toBigInt(r?.issued_at ?? r?.issuedAt),
  };
}

export function toCredential(input: unknown): Credential {
  const r = asRecord(input);
  return {
    issuer: String(r?.issuer ?? ""),
    subject: String(r?.subject ?? ""),
    credentialType: String(
      r?.credential_type ?? r?.credentialType ?? ""
    ),
    contentHash: toBytes(r?.content_hash ?? r?.contentHash),
    issuedAt: toBigInt(r?.issued_at ?? r?.issuedAt),
    expiresAt: toBigInt(r?.expires_at ?? r?.expiresAt),
  };
}

export function toSignals(input: unknown): Signals {
  const r = asRecord(input);
  return {
    txVolume: toNumber(r?.tx_volume ?? r?.txVolume),
    credentialCount: toNumber(
      r?.credential_count ?? r?.credentialCount
    ),
    governanceVotes: toNumber(
      r?.governance_votes ?? r?.governanceVotes
    ),
    accountAgeDays: toNumber(
      r?.account_age_days ?? r?.accountAgeDays
    ),
    defiInteractions: toNumber(
      r?.defi_interactions ?? r?.defiInteractions
    ),
    updatedAt: toBigInt(r?.updated_at ?? r?.updatedAt),
    oracleCount: toNumber(r?.oracle_count ?? r?.oracleCount),
  };
}

export function toOracleProvenance(input: unknown): OracleProvenance {
  const r = asRecord(input);
  return {
    name: String(r?.name ?? ""),
    url: String(r?.url ?? ""),
    recordedAt: toBigInt(r?.recorded_at ?? r?.recordedAt),
  };
}

export function toDispute(input: unknown): Dispute {
  const r = asRecord(input);
  return {
    challenger: String(r?.challenger ?? ""),
    openedAt: toBigInt(r?.opened_at ?? r?.openedAt),
  };
}

export function toIdentityProfile(input: unknown): IdentityProfile {
  const r = asRecord(input);
  return {
    subject: String(r?.subject ?? ""),
    hasSoulbound: Boolean(
      r?.has_soulbound ?? r?.hasSoulbound ?? false
    ),
    reputationScore: toNumber(
      r?.reputation_score ?? r?.reputationScore
    ),
    credentialCount: toNumber(
      r?.credential_count ?? r?.credentialCount
    ),
  };
}

export function toSubmission(input: unknown): Submission {
  const r = asRecord(input);
  return {
    txVolume: toNumber(r?.tx_volume ?? r?.txVolume),
    credentialCount: toNumber(
      r?.credential_count ?? r?.credentialCount
    ),
    governanceVotes: toNumber(
      r?.governance_votes ?? r?.governanceVotes
    ),
    accountAgeDays: toNumber(
      r?.account_age_days ?? r?.accountAgeDays
    ),
    defiInteractions: toNumber(
      r?.defi_interactions ?? r?.defiInteractions
    ),
    updatedAt: toBigInt(r?.updated_at ?? r?.updatedAt),
    nonce: toBigInt(r?.nonce),
    evidenceHash: toBytes(r?.evidence_hash ?? r?.evidenceHash),
    evidenceUri: String(r?.evidence_uri ?? r?.evidenceUri ?? ""),
  };
}

export function toScoreUpdate(input: unknown): ScoreUpdate {
  const r = asRecord(input);
  return {
    oracle: String(r?.oracle ?? ""),
    nonce: toBigInt(r?.nonce),
    submittedScore: toNumber(
      r?.submitted_score ?? r?.submittedScore
    ),
    aggregateScore: toNumber(
      r?.aggregate_score ?? r?.aggregateScore
    ),
    updatedAt: toBigInt(r?.updated_at ?? r?.updatedAt),
  };
}

export function toCorrection(input: unknown): Correction {
  const r = asRecord(input);
  return {
    resolver: String(r?.resolver ?? ""),
    reason: String(r?.reason ?? ""),
    evidenceHash: toBytes(r?.evidence_hash ?? r?.evidenceHash),
    clearSignals: Boolean(
      r?.clear_signals ?? r?.clearSignals ?? false
    ),
    resolvedAt: toBigInt(r?.resolved_at ?? r?.resolvedAt),
    priorScore: toNumber(r?.prior_score ?? r?.priorScore),
    newScore: toNumber(r?.new_score ?? r?.newScore),
  };
}
