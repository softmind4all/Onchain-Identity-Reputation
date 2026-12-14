export { DEFAULT_TTL_EXTEND_TO } from "./client";
export { SoulboundTokenClient } from "./soulbound-token";
export { CredentialRegistryClient } from "./credential-registry";
export { ReputationScoreClient } from "./reputation-score";
export { IdentityAggregatorClient } from "./identity-aggregator";
export { KeypairSigner, KeypairMessageSigner, asSigner } from "./signer";
export type { MessageSigner, SignerLike } from "./signer";
export { getTransactionStatus } from "./transaction";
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
export {
  discoverCredentialTypes,
  getAddressHistory,
} from "./events";
export type {
  AddressHistoryOptions,
  DiscoveredCredentialType,
  DiscoverOptions,
  HistoryContract,
  IdentityHistoryEvent,
} from "./events";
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
export type {
  Correction,
  Credential,
  CredentialStatus,
  CredentialStatusResult,
  Dispute,
  IdentityProfile,
  OracleProvenance,
  RecoveryRequest,
  ScoreUpdate,
  Signals,
  SignalInput,
  StellarIdentityConfig,
  Signer,
  Submission,
  SubmissionEvidence,
  TokenData,
  TransactionResult,
  TransactionStatusResult,
} from "./types";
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
