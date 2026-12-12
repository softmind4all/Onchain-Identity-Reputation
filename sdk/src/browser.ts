// Browser-safe entry point for the SDK.
//
// Import this subpath (`@stellar-identity/sdk/browser`) from a bundler. It
// exports the contract clients, converters, and types but never the
// `KeypairSigner`, so local key material and keypair signing code stay out of
// the browser bundle. Browsers sign through a wallet (for example Freighter)
// via the `Signer` interface.
export { SoulboundTokenClient } from "./soulbound-token";
export { CredentialRegistryClient } from "./credential-registry";
export { ReputationScoreClient } from "./reputation-score";
export { IdentityAggregatorClient } from "./identity-aggregator";
export {
  toTokenData,
  toCredential,
  toSignals,
  toIdentityProfile,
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
export { discoverCredentialTypes } from "./events";
export type {
  DiscoveredCredentialType,
  DiscoverOptions,
} from "./events";
export type {
  TokenData,
  Credential,
  Signals,
  SignalInput,
  IdentityProfile,
  StellarIdentityConfig,
  Signer,
  TransactionResult,
} from "./types";
