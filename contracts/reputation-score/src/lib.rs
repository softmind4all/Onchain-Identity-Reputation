//! # Reputation Score Contract
//!
//! Computes and stores a numeric reputation score for each identity.
//!
//! ## Design (inspired by Nomis Protocol's multi-metric approach)
//! - Score is a u32 in range [0, 1000]
//! - Score is composed of weighted signals submitted by trusted oracles
//! - Signals: transaction_volume, credential_count, governance_votes,
//!   account_age_days, defi_interactions — each normalized to [0, 100]
//! - Weights (basis points, sum = 1000): credentials 30%, tx volume 25%,
//!   account age 15%, governance 15%, DeFi 15%
//! - Final score = weighted sum / 100, explicitly clamped to [0, 1000]
//!
//! ## Trust model
//! Oracles are admin-whitelisted. A compromised oracle can push arbitrary
//! values for any subject, so the oracle set must be minimized and monitored.
//! This is documented as a residual risk; a multi-oracle quorum is a future
//! hardening step.
//!
//! ## Contributor Guide
//! - `add_oracle` / `remove_oracle` → admin manages the oracle set
//! - `submit_signals` → oracle pushes raw signal values for a subject
//! - `score`          → read the current score for an address
//! - `signals`        → read raw signal breakdown for an address

#![no_std]
// The signal vector is part of the public contract ABI; keeping it flat is
// intentional rather than hiding it behind an extra struct.
#![allow(clippy::too_many_arguments)]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env};

// ── TTL policy ───────────────────────────────────────────────────────────────
const TTL_THRESHOLD: u32 = 100;
const TTL_EXTEND_TO: u32 = 100_000;

// ── Score bounds and weights (basis points, sum = 1000) ───────────────────────
pub const SCORE_MIN: u32 = 0;
pub const SCORE_MAX: u32 = 1000;
const SIGNAL_MAX: u32 = 100;

const W_TX_VOLUME: u32 = 250;
const W_CREDENTIALS: u32 = 300;
const W_GOV_VOTES: u32 = 150;
const W_ACCOUNT_AGE: u32 = 150;
const W_DEFI: u32 = 150;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Oracle(Address),
    Signals(Address),
}

// ── Data types ────────────────────────────────────────────────────────────────

/// Raw signals submitted by oracles. Each value is normalized [0, 100].
#[contracttype]
#[derive(Clone, Default)]
pub struct Signals {
    /// Normalized transaction volume score [0, 100]
    pub tx_volume: u32,
    /// Number of valid credentials (capped at 100 for scoring)
    pub credential_count: u32,
    /// Governance votes cast (capped at 100)
    pub governance_votes: u32,
    /// Account age in days (capped at 100 → ~3 months = max)
    pub account_age_days: u32,
    /// DeFi protocol interactions (capped at 100)
    pub defi_interactions: u32,
    /// Last updated ledger timestamp
    pub updated_at: u64,
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct ReputationScore;

#[contractimpl]
impl ReputationScore {
    /// Initialize the contract with an admin address.
    ///
    /// The admin must authorize initialization; deploy and initialize atomically.
    pub fn initialize(env: Env, admin: Address) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        bump_instance(&env);
    }

    /// Register a trusted oracle that can submit signal data.
    pub fn add_oracle(env: Env, oracle: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Oracle(oracle.clone()), &true);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("addoracle"),), (oracle,));
    }

    /// Remove an oracle. Existing scores remain until replaced by another
    /// authorized oracle or admin action.
    pub fn remove_oracle(env: Env, oracle: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .remove(&DataKey::Oracle(oracle.clone()));
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("rmoracle"),), (oracle,));
    }

    /// Returns true if `oracle` is authorized to submit signals.
    pub fn is_oracle(env: Env, oracle: Address) -> bool {
        let trusted = env
            .storage()
            .instance()
            .get(&DataKey::Oracle(oracle))
            .unwrap_or(false);
        if trusted {
            bump_instance(&env);
        }
        trusted
    }

    /// Oracle submits updated signals for a subject address.
    ///
    /// Each input is clamped to [0, 100] before storage. The oracle must be
    /// whitelisted and must authorize the call. Replay of signed invocations
    /// is prevented by Soroban's authorization nonce.
    pub fn submit_signals(
        env: Env,
        oracle: Address,
        subject: Address,
        tx_volume: u32,
        credential_count: u32,
        governance_votes: u32,
        account_age_days: u32,
        defi_interactions: u32,
    ) {
        oracle.require_auth();
        let trusted: bool = env
            .storage()
            .instance()
            .get(&DataKey::Oracle(oracle.clone()))
            .unwrap_or(false);
        if !trusted {
            panic!("oracle not authorized");
        }

        let signals = Signals {
            tx_volume: tx_volume.min(SIGNAL_MAX),
            credential_count: credential_count.min(SIGNAL_MAX),
            governance_votes: governance_votes.min(SIGNAL_MAX),
            account_age_days: account_age_days.min(SIGNAL_MAX),
            defi_interactions: defi_interactions.min(SIGNAL_MAX),
            updated_at: env.ledger().timestamp(),
        };
        let key = DataKey::Signals(subject.clone());
        env.storage().persistent().set(&key, &signals);
        bump_persistent(&env, &key);
        env.events().publish(
            (symbol_short!("update"),),
            (subject, Self::compute(&signals)),
        );
    }

    /// Returns the computed reputation score [0, 1000].
    pub fn score(env: Env, subject: Address) -> u32 {
        let key = DataKey::Signals(subject);
        let signals: Signals = match env.storage().persistent().get(&key) {
            Some(signals) => {
                bump_persistent(&env, &key);
                signals
            }
            None => return SCORE_MIN,
        };
        Self::compute(&signals).min(SCORE_MAX)
    }

    /// Returns the raw signal breakdown for a subject.
    pub fn signals(env: Env, subject: Address) -> Signals {
        let key = DataKey::Signals(subject);
        match env.storage().persistent().get(&key) {
            Some(signals) => {
                bump_persistent(&env, &key);
                signals
            }
            None => Signals::default(),
        }
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    fn compute(s: &Signals) -> u32 {
        let weighted = s.tx_volume * W_TX_VOLUME
            + s.credential_count * W_CREDENTIALS
            + s.governance_votes * W_GOV_VOTES
            + s.account_age_days * W_ACCOUNT_AGE
            + s.defi_interactions * W_DEFI;
        (weighted / 100).min(SCORE_MAX)
    }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

fn read_admin(env: &Env) -> Address {
    match env.storage().instance().get(&DataKey::Admin) {
        Some(admin) => admin,
        None => panic!("not initialized"),
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    fn setup() -> (Env, Address, Address, ReputationScoreClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register_contract(None, ReputationScore);
        let client = ReputationScoreClient::new(&env, &id);
        let admin = Address::generate(&env);
        let oracle = Address::generate(&env);
        client.initialize(&admin);
        client.add_oracle(&oracle);
        (env, admin, oracle, client)
    }

    #[test]
    fn default_score_is_zero() {
        let (env, _admin, _oracle, client) = setup();
        let user = Address::generate(&env);
        assert_eq!(client.score(&user), 0);
    }

    #[test]
    fn perfect_signals_give_max_score() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    fn partial_signals_score_correctly() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        // Only credentials filled (100) → 300/1000
        client.submit_signals(&oracle, &user, &0, &100, &0, &0, &0);
        assert_eq!(client.score(&user), 300);
    }

    #[test]
    fn out_of_range_signals_are_clamped() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &10_000, &10_000, &10_000, &10_000, &10_000);
        let signals = client.signals(&user);
        assert_eq!(signals.tx_volume, 100);
        assert_eq!(signals.credential_count, 100);
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    #[should_panic(expected = "oracle not authorized")]
    fn unauthorized_oracle_fails() {
        let (env, _admin, _oracle, client) = setup();
        let rogue = Address::generate(&env);
        let user = Address::generate(&env);
        client.submit_signals(&rogue, &user, &50, &50, &50, &50, &50);
    }

    #[test]
    fn removed_oracle_cannot_submit() {
        let (env, _admin, oracle, client) = setup();
        client.remove_oracle(&oracle);
        assert!(!client.is_oracle(&oracle));
        let user = Address::generate(&env);
        assert!(client
            .try_submit_signals(&oracle, &user, &1, &1, &1, &1, &1)
            .is_err());
    }

    #[test]
    fn unauthorized_oracle_management_is_rejected() {
        let (env, _admin, _oracle, client) = setup();
        env.mock_auths(&[]);
        assert!(client.try_add_oracle(&Address::generate(&env)).is_err());
    }
}
