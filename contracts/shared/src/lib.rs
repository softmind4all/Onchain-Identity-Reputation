#![no_std]

use soroban_sdk::contracterror;

/// Shared error codes used across all contracts.
/// Using a common enum prevents collisions when contracts are composed.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    Unauthorized = 2,
    NotFound = 3,
    AlreadyExists = 4,
    Expired = 5,
    InvalidInput = 6,
    InsufficientQuorum = 7,
    Disputed = 8,
    TimelockNotReady = 9,
    InvalidState = 10,
}

/// Well-known credential type strings.
pub mod credential_types {
    pub const KYC: &str = "KYC";
    pub const PROOF_OF_HUMANITY: &str = "ProofOfHumanity";
    pub const STELLAR_DEVELOPER: &str = "StellarDeveloper";
    pub const GIT_CONTRIBUTOR: &str = "GitContributor";
    pub const DAO_MEMBER: &str = "DaoMember";
    pub const DEFI_USER: &str = "DeFiUser";
}

/// Score range constants.
pub const SCORE_MIN: u32 = 0;
pub const SCORE_MAX: u32 = 1000;

/// Standard Soroban storage TTL thresholds and bump amounts (in ledgers, ~5s/ledger).
pub const INSTANCE_TTL_THRESHOLD: u32 = 100_800; // ~5.8 days
pub const INSTANCE_TTL_BUMP: u32 = 518_400; // ~30 days
pub const PERSISTENT_TTL_THRESHOLD: u32 = 100_800;
pub const PERSISTENT_TTL_BUMP: u32 = 518_400;

/// Default maximum age (in seconds) before oracle signals are considered stale (30 days).
pub const DEFAULT_MAX_SIGNAL_AGE_SECS: u64 = 30 * 86_400;

/// Domain separation prefix for salted credential commitments.
pub const CREDENTIAL_COMMITMENT_DOMAIN: &str = "stellar-identity:cred:v1";
