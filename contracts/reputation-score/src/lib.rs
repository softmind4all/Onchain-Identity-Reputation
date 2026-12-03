//! # Reputation Score Contract
//!
//! Computes and stores a numeric reputation score [0, 1000] for each identity.
//!
//! ## Design
//! - Score is a u32 in range [0, 1000]
//! - All 5 input signals are normalized [0, 100] (clamped on submission)
//! - Weights (sum = 1000): credentials 300, tx_volume 250, gov_votes 150,
//!   account_age 150, defi_interactions 150
//! - Formula: sum(signal_i * weight_i) / 100 -> [0, 1000]
//! - Oracles are whitelisted by admin and can be removed via `remove_oracle`

#![no_std]
#![allow(clippy::too_many_arguments)]

use shared::{
    Error, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_BUMP,
    PERSISTENT_TTL_THRESHOLD, SCORE_MAX,
};
use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env};

// ── Weights (basis points, sum = 1000) ───────────────────────────────────────
const W_TX_VOLUME: u32 = 250;
const W_CREDENTIALS: u32 = 300;
const W_GOV_VOTES: u32 = 150;
const W_ACCOUNT_AGE: u32 = 150;
const W_DEFI: u32 = 150;

const SIGNAL_MAX: u32 = 100;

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
#[derive(Clone, Default, Debug, Eq, PartialEq)]
pub struct Signals {
    /// Normalized transaction volume score [0, 100]
    pub tx_volume: u32,
    /// Normalized credential count score [0, 100]
    pub credential_count: u32,
    /// Normalized governance votes score [0, 100]
    pub governance_votes: u32,
    /// Normalized account age score [0, 100]
    pub account_age_days: u32,
    /// Normalized DeFi interactions score [0, 100]
    pub defi_interactions: u32,
    /// Last updated ledger timestamp
    pub updated_at: u64,
}

// ── Helpers ──────────────────────────────────────────────────────────────────

fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
}

fn require_admin(env: &Env) -> Result<Address, Error> {
    let admin: Address = env
        .storage()
        .instance()
        .get(&DataKey::Admin)
        .ok_or(Error::NotFound)?;
    admin.require_auth();
    extend_instance(env);
    Ok(admin)
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct ReputationScore;

#[contractimpl]
#[allow(clippy::too_many_arguments)]
impl ReputationScore {
    pub fn initialize(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        extend_instance(&env);
        env.events().publish((symbol_short!("init"),), (admin,));
        Ok(())
    }

    pub fn transfer_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let old_admin = require_admin(&env)?;
        new_admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        env.events()
            .publish((symbol_short!("adm_xfer"),), (old_admin, new_admin));
        Ok(())
    }

    /// Register a trusted oracle that can submit signal data.
    pub fn add_oracle(env: Env, oracle: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::Oracle(oracle.clone()), &true);
        env.events().publish((symbol_short!("add_ora"),), (oracle,));
        Ok(())
    }

    /// Remove a trusted oracle.
    pub fn remove_oracle(env: Env, oracle: Address) -> Result<(), Error> {
        require_admin(&env)?;
        let key = DataKey::Oracle(oracle.clone());
        if !env.storage().instance().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage().instance().remove(&key);
        env.events().publish((symbol_short!("rem_ora"),), (oracle,));
        Ok(())
    }

    /// Check whether `oracle` is currently authorized.
    pub fn is_oracle(env: Env, oracle: Address) -> bool {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Oracle(oracle))
            .unwrap_or(false)
    }

    /// Oracle submits updated normalized signals [0, 100] for a subject address.
    pub fn submit_signals(
        env: Env,
        oracle: Address,
        subject: Address,
        tx_volume: u32,
        credential_count: u32,
        governance_votes: u32,
        account_age_days: u32,
        defi_interactions: u32,
    ) -> Result<(), Error> {
        oracle.require_auth();
        extend_instance(&env);

        let trusted: bool = env
            .storage()
            .instance()
            .get(&DataKey::Oracle(oracle.clone()))
            .unwrap_or(false);
        if !trusted {
            return Err(Error::Unauthorized);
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
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        let computed = Self::compute(&signals);
        env.events()
            .publish((symbol_short!("update"),), (oracle, subject, computed));
        Ok(())
    }

    /// Returns the computed reputation score [0, 1000].
    pub fn score(env: Env, subject: Address) -> u32 {
        extend_instance(&env);
        let key = DataKey::Signals(subject);
        let signals: Signals = match env.storage().persistent().get(&key) {
            Some(s) => {
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                s
            }
            None => Signals::default(),
        };
        Self::compute(&signals)
    }

    /// Returns the raw signal breakdown for a subject.
    pub fn signals(env: Env, subject: Address) -> Signals {
        extend_instance(&env);
        let key = DataKey::Signals(subject);
        match env.storage().persistent().get(&key) {
            Some(s) => {
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                s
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

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    fn setup() -> (Env, Address, Address, ReputationScoreClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(ReputationScore, ());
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
    fn signals_clamped_at_100() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &999, &999, &999, &999, &999);
        assert_eq!(client.score(&user), 1000);
        let stored = client.signals(&user);
        assert_eq!(stored.tx_volume, 100);
    }

    #[test]
    fn partial_signals_score_correctly() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        // Only credentials filled (100) -> 300/1000
        client.submit_signals(&oracle, &user, &0, &100, &0, &0, &0);
        assert_eq!(client.score(&user), 300);
    }

    #[test]
    fn unauthorized_oracle_fails() {
        let (env, _admin, _oracle, client) = setup();
        let rogue = Address::generate(&env);
        let user = Address::generate(&env);
        assert_eq!(
            client.try_submit_signals(&rogue, &user, &50, &50, &50, &50, &50),
            Err(Ok(Error::Unauthorized))
        );
    }

    #[test]
    fn remove_oracle_blocks_submission() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        client.remove_oracle(&oracle);
        assert!(!client.is_oracle(&oracle));
        assert_eq!(
            client.try_submit_signals(&oracle, &user, &50, &50, &50, &50, &50),
            Err(Ok(Error::Unauthorized))
        );
    }
}
