import {
  buildSelectiveCommitment,
  createSelectivePresentation,
  hexToBytes,
} from "@stellar-identity/sdk/browser";

export const DEFAULT_REQUIREMENTS = [
  { claim: "kycLevel", op: "gte", value: 2 },
];

const ALLOWED_OPS = new Set(["exists", "equals", "notEquals", "in", "gte", "lte"]);

export function parseCredentialPack(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `credential pack is not valid JSON: ${error instanceof Error ? error.message : error}`,
      { cause: error }
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("credential pack must be a JSON object");
  }
  for (const field of ["issuer", "subject", "credentialType"]) {
    if (typeof parsed[field] !== "string" || parsed[field].length === 0) {
      throw new Error(`credential pack ${field} must be a non-empty string`);
    }
  }
  if (
    !parsed.claims ||
    typeof parsed.claims !== "object" ||
    Array.isArray(parsed.claims) ||
    Object.keys(parsed.claims).length === 0
  ) {
    throw new Error("credential pack claims must be a non-empty object");
  }
  if (
    !parsed.salts ||
    typeof parsed.salts !== "object" ||
    Array.isArray(parsed.salts)
  ) {
    throw new Error("credential pack salts must be an object of hex strings");
  }
  const salts = {};
  for (const name of Object.keys(parsed.claims)) {
    const raw = parsed.salts[name];
    if (typeof raw !== "string") {
      throw new Error(`credential pack salt for ${name} is missing`);
    }
    const bytes = hexToBytes(raw);
    if (bytes.length !== 32) {
      throw new Error(`credential pack salt for ${name} must be 32 bytes`);
    }
    salts[name] = bytes;
  }
  const disclose = Array.isArray(parsed.disclose)
    ? parsed.disclose.map(String)
    : undefined;
  return {
    issuer: parsed.issuer,
    subject: parsed.subject,
    credentialType: parsed.credentialType,
    contentHash:
      typeof parsed.contentHash === "string" ? parsed.contentHash : undefined,
    claims: parsed.claims,
    salts,
    disclose,
  };
}

export function parseRequirements(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `requirements are not valid JSON: ${error instanceof Error ? error.message : error}`,
      { cause: error }
    );
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("requirements must be a non-empty JSON array");
  }
  for (const [index, requirement] of parsed.entries()) {
    if (!requirement || typeof requirement !== "object") {
      throw new Error(`requirement ${index} must be an object`);
    }
    if (typeof requirement.claim !== "string" || !requirement.claim) {
      throw new Error(`requirement ${index} needs a claim name`);
    }
    if (!ALLOWED_OPS.has(requirement.op)) {
      throw new Error(`requirement ${index} has unsupported op`);
    }
  }
  return parsed;
}

export async function buildPresentationFromPack({
  packText,
  challenge,
  signer,
  disclose,
}) {
  const pack = parseCredentialPack(packText);
  if (pack.subject !== signer.publicKey()) {
    throw new Error(
      "credential pack subject does not match the connected wallet"
    );
  }
  const commitment = await buildSelectiveCommitment({
    issuer: pack.issuer,
    subject: pack.subject,
    credentialType: pack.credentialType,
    claims: pack.claims,
    salts: pack.salts,
  });
  const computedHash = Array.from(commitment.contentHash, (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  if (pack.contentHash && pack.contentHash !== computedHash) {
    throw new Error(
      `credential pack contentHash does not match its claims/salts (computed ${computedHash})`
    );
  }
  const claimsToDisclose =
    disclose && disclose.length > 0 ? disclose : pack.disclose ?? [];
  const presentation = await createSelectivePresentation({
    commitment,
    credential: {
      issuer: pack.issuer,
      subject: pack.subject,
      credentialType: pack.credentialType,
    },
    claims: pack.claims,
    disclose: claimsToDisclose,
    challenge,
    signer,
  });
  return { commitment, presentation, contentHash: computedHash };
}

export async function issueChallengeForVerifier(verifier, purpose = "lending-kyc") {
  return verifier.issueChallenge({ purpose });
}
