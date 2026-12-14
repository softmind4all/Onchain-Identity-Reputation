import { parseContentHash } from "./format";

export const MAX_CORRECTION_REASON_BYTES = 256;

const STELLAR_ADDRESS = /^G[A-Z2-7]{55}$/;

export function validateDisputeSubject(value: string): string {
  const subject = value.trim();
  if (!STELLAR_ADDRESS.test(subject)) {
    throw new Error("dispute subject must be a valid Stellar address");
  }
  return subject;
}

export interface ValidatedCorrection {
  reason: string;
  evidenceHashHex: string;
  evidenceHash: Uint8Array;
}

export function validateCorrection(
  reason: string,
  evidenceHashHex: string
): ValidatedCorrection {
  const cleanedReason = reason.trim();
  if (!cleanedReason) {
    throw new Error("correction reason is required");
  }
  const byteLength = new TextEncoder().encode(cleanedReason).length;
  if (byteLength > MAX_CORRECTION_REASON_BYTES) {
    throw new Error(
      `correction reason must be at most ${MAX_CORRECTION_REASON_BYTES} UTF-8 bytes`
    );
  }
  let evidenceHash: Uint8Array;
  try {
    evidenceHash = parseContentHash(evidenceHashHex);
  } catch {
    throw new Error(
      "correction evidence hash must be 64 hexadecimal characters (32 bytes)"
    );
  }
  const normalizedHash = evidenceHashHex.trim().replace(/^0x/i, "").toLowerCase();
  return {
    reason: cleanedReason,
    evidenceHashHex: normalizedHash,
    evidenceHash,
  };
}
