import type {
  Credential,
  IdentityProfile,
  Signals,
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

export function toTokenData(raw: any): TokenData {
  return {
    uri: String(raw?.uri ?? ""),
    issuedAt: toBigInt(raw?.issued_at ?? raw?.issuedAt),
  };
}

export function toCredential(raw: any): Credential {
  return {
    issuer: String(raw?.issuer ?? ""),
    subject: String(raw?.subject ?? ""),
    credentialType: String(
      raw?.credential_type ?? raw?.credentialType ?? ""
    ),
    contentHash: toBytes(raw?.content_hash ?? raw?.contentHash),
    issuedAt: toBigInt(raw?.issued_at ?? raw?.issuedAt),
    expiresAt: toBigInt(raw?.expires_at ?? raw?.expiresAt),
  };
}

export function toSignals(raw: any): Signals {
  return {
    txVolume: toNumber(raw?.tx_volume ?? raw?.txVolume),
    credentialCount: toNumber(
      raw?.credential_count ?? raw?.credentialCount
    ),
    governanceVotes: toNumber(
      raw?.governance_votes ?? raw?.governanceVotes
    ),
    accountAgeDays: toNumber(
      raw?.account_age_days ?? raw?.accountAgeDays
    ),
    defiInteractions: toNumber(
      raw?.defi_interactions ?? raw?.defiInteractions
    ),
    updatedAt: toBigInt(raw?.updated_at ?? raw?.updatedAt),
    oracleCount: toNumber(raw?.oracle_count ?? raw?.oracleCount),
  };
}

export function toIdentityProfile(raw: any): IdentityProfile {
  return {
    subject: String(raw?.subject ?? ""),
    hasSoulbound: Boolean(
      raw?.has_soulbound ?? raw?.hasSoulbound ?? false
    ),
    reputationScore: toNumber(
      raw?.reputation_score ?? raw?.reputationScore
    ),
    credentialCount: toNumber(
      raw?.credential_count ?? raw?.credentialCount
    ),
  };
}
