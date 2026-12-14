import type {
  ClaimValue,
  DisclosureRequirement,
  PresentationVerifier,
  ProofChallenge,
  SelectiveCommitment,
  SelectivePresentation,
} from "@stellar-identity/sdk/browser";

export const DEFAULT_REQUIREMENTS: DisclosureRequirement[];
export interface CredentialPack {
  issuer: string;
  subject: string;
  credentialType: string;
  contentHash?: string;
  claims: Record<string, ClaimValue>;
  salts: Record<string, Uint8Array>;
  disclose?: string[];
}
export function parseCredentialPack(text: string): CredentialPack;
export function parseRequirements(text: string): DisclosureRequirement[];
export function buildPresentationFromPack(input: {
  packText: string;
  challenge: ProofChallenge;
  signer: { publicKey(): string; signMessage(message: string): Promise<Uint8Array> };
  disclose?: string[];
}): Promise<{
  commitment: SelectiveCommitment;
  presentation: SelectivePresentation;
  contentHash: string;
}>;
export function issueChallengeForVerifier(
  verifier: PresentationVerifier,
  purpose?: string
): Promise<ProofChallenge>;
