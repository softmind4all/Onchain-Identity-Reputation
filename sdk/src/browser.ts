// Browser-safe entry point for the SDK.
//
// Import this subpath (`@stellar-identity/sdk/browser`) from a bundler. It
// exports the contract clients, converters, and types but never the
// `KeypairSigner`, so local key material and keypair signing code stay out of
// the browser bundle. Browsers sign through a wallet (for example Freighter)
// via the `Signer` interface.
export { DEFAULT_TTL_EXTEND_TO } from "./client";
export { SoulboundTokenClient } from "./soulbound-token";
export { CredentialRegistryClient } from "./credential-registry";
export { ReputationScoreClient } from "./reputation-score";
export { IdentityAggregatorClient } from "./identity-aggregator";
export {
  toTokenData,
  toCredential,
  toSignals,
  toOracleProvenance,
  toDispute,
  toIdentityProfile,
  toSubmission,
  toScoreUpdate,
  toCorrection,
} from "./convert";
export {
  buildCredentialCommitment,
  verifyCredentialCommitment,
  encodeCommitmentPreimage,
  generateSalt,
  COMMITMENT_DOMAIN,
  SALT_LENGTH,
} from "./commitment";
export type {
  CredentialCommitment,
  CredentialCommitmentInput,
} from "./commitment";
export { discoverCredentialTypes, getAddressHistory } from "./events";
export type {
  AddressHistoryOptions,
  DiscoveredCredentialType,
  DiscoverOptions,
  HistoryContract,
  IdentityHistoryEvent,
} from "./events";
export { getTransactionStatus } from "./transaction";
export {
  SELECTIVE_DISCLOSURE_DOMAIN,
  PRESENTATION_VERSION,
  CHALLENGE_VERSION,
  DISCLOSURE_SALT_LENGTH,
  HASH_LENGTH,
  DEFAULT_CHALLENGE_TTL_SECONDS,
  MAX_PROOF_DEPTH,
  buildSelectiveCommitment,
  encodeLeafPreimage,
  encodeSelectiveCredentialPreimage,
  createChallenge,
  createSelectivePresentation,
  presentationSigningMessage,
  verifyHolderSignature,
  verifySep53Signature,
  verifySelectivePresentation,
  evaluateRequirements,
  canonicalJson,
  bytesToHex,
  hexToBytes,
  InMemoryChallengeStore,
  PresentationVerifier,
  createCredentialResolver,
} from "./disclosure";
export type {
  ClaimValue,
  SelectiveCredentialInput,
  SelectiveCommitment,
  ProofChallenge,
  MerkleStep,
  RevealedClaim,
  SelectivePresentation,
  MessageSignerLike,
  DisclosureRequirement,
  RequirementResult,
  OnChainCredentialState,
  VerifiedDisclosureResult,
  ChallengeStore,
  PresentationVerifierOptions,
  DisclosureCredentialReader,
} from "./disclosure";
export type {
  Correction,
  Credential,
  CredentialStatus,
  CredentialStatusResult,
  Dispute,
  OracleProvenance,
  RecoveryRequest,
  ScoreUpdate,
  Signals,
  SignalInput,
  IdentityProfile,
  StellarIdentityConfig,
  Signer,
  Submission,
  SubmissionEvidence,
  TokenData,
  TransactionResult,
  TransactionStatusResult,
} from "./types";
