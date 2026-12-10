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
//! - Multi-oracle quorum + median aggregation across fresh attestations
//! - Time-decay when signals exceed `max_age_secs`
//! - Dispute freeze & admin/governance resolution

#![no_std]
#![allow(clippy::too_many_arguments)]

use shared::{
    Error, DEFAULT_MAX_SIGNAL_AGE_SECS, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD,
    PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD, SCORE_MAX,
};
use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Vec};

// ── Weights (basis points, sum = 1000) ───────────────────────────────────────
const W_TX_VOLUME: u32 = 250;
const W_CREDENTIALS: u32 = 300;
const W_GOV_VOTES: u32 = 150;
const W_ACCOUNT_AGE: u32 = 150;
const W_DEFI: u32 = 150;

const SIGNAL_MAX: u32 = 100;
const DEFAULT_MAX_DISAGREEMENT: u32 = 40;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Oracle(Address),
    Signals(Address),
    MinQuorum,
    MaxAgeSecs,
    MaxDisagreement,
    Attestation(Address, Address), // (subject, oracle)
    SubjectOracles(Address),       // Vec<Address>
    Dispute(Address),              // bool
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

/// Per-oracle attestation record for provenance and median aggregation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OracleAttestation {
    pub oracle: Address,
    pub signals: Signals,
    pub attested_at: u64,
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

fn get_min_quorum(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::MinQuorum)
        .unwrap_or(1)
}

fn get_max_age_secs(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::MaxAgeSecs)
        .unwrap_or(DEFAULT_MAX_SIGNAL_AGE_SECS)
}

fn get_max_disagreement(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::MaxDisagreement)
        .unwrap_or(DEFAULT_MAX_DISAGREEMENT)
}

/// Sort a small `Vec<u32>` in place and return its median (and spread = max - min).
fn median_and_spread(vals: &mut Vec<u32>) -> (u32, u32) {
    let n = vals.len();
    for i in 1..n {
        let key = vals.get(i).unwrap_or(0);
        let mut j = i;
        while j > 0 {
            let prev = vals.get(j - 1).unwrap_or(0);
            if prev <= key {
                break;
            }
            vals.set(j, prev);
            j -= 1;
        }
        vals.set(j, key);
    }
    let min_v = vals.get(0).unwrap_or(0);
    let max_v = vals.get(n - 1).unwrap_or(0);
    let med = if n % 2 == 1 {
        vals.get(n / 2).unwrap_or(0)
    } else {
        let a = vals.get(n / 2 - 1).unwrap_or(0);
        let b = vals.get(n / 2).unwrap_or(0);
        (a + b) / 2
    };
    (med, max_v.saturating_sub(min_v))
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
        env.storage().instance().set(&DataKey::MinQuorum, &1u32);
        env.storage()
            .instance()
            .set(&DataKey::MaxAgeSecs, &DEFAULT_MAX_SIGNAL_AGE_SECS);
        env.storage()
            .instance()
            .set(&DataKey::MaxDisagreement, &DEFAULT_MAX_DISAGREEMENT);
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

    pub fn admin(env: Env) -> Result<Address, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotFound)
    }

    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_admin(&env)?;
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    /// Set minimum independent oracle attestations required to finalize a score.
    pub fn set_min_quorum(env: Env, quorum: u32) -> Result<(), Error> {
        require_admin(&env)?;
        if quorum == 0 {
            return Err(Error::InvalidInput);
        }
        env.storage().instance().set(&DataKey::MinQuorum, &quorum);
        env.events().publish((symbol_short!("set_qrm"),), (quorum,));
        Ok(())
    }

    pub fn min_quorum(env: Env) -> u32 {
        extend_instance(&env);
        get_min_quorum(&env)
    }

    /// Set maximum signal freshness age in seconds before decay / stale filtering.
    pub fn set_max_age_secs(env: Env, max_age_secs: u64) -> Result<(), Error> {
        require_admin(&env)?;
        if max_age_secs == 0 {
            return Err(Error::InvalidInput);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxAgeSecs, &max_age_secs);
        env.events()
            .publish((symbol_short!("set_age"),), (max_age_secs,));
        Ok(())
    }

    /// Set disagreement threshold (0..=100) that triggers a disagreement warning event.
    pub fn set_max_disagreement(env: Env, max_disagreement: u32) -> Result<(), Error> {
        require_admin(&env)?;
        if max_disagreement > SIGNAL_MAX {
            return Err(Error::InvalidInput);
        }
        env.storage()
            .instance()
            .set(&DataKey::MaxDisagreement, &max_disagreement);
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
    /// Records per-oracle attestation and updates aggregated median signals once quorum is met.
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

        if env
            .storage()
            .persistent()
            .get::<DataKey, bool>(&DataKey::Dispute(subject.clone()))
            .unwrap_or(false)
        {
            return Err(Error::Disputed);
        }

        let now = env.ledger().timestamp();
        let signals = Signals {
            tx_volume: tx_volume.min(SIGNAL_MAX),
            credential_count: credential_count.min(SIGNAL_MAX),
            governance_votes: governance_votes.min(SIGNAL_MAX),
            account_age_days: account_age_days.min(SIGNAL_MAX),
            defi_interactions: defi_interactions.min(SIGNAL_MAX),
            updated_at: now,
        };

        let att = OracleAttestation {
            oracle: oracle.clone(),
            signals,
            attested_at: now,
        };
        let att_key = DataKey::Attestation(subject.clone(), oracle.clone());
        env.storage().persistent().set(&att_key, &att);
        env.storage().persistent().extend_ttl(
            &att_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        let oracles_key = DataKey::SubjectOracles(subject.clone());
        let mut subject_oracles: Vec<Address> = env
            .storage()
            .persistent()
            .get(&oracles_key)
            .unwrap_or_else(|| Vec::new(&env));
        if !subject_oracles.contains(&oracle) {
            subject_oracles.push_back(oracle.clone());
            env.storage()
                .persistent()
                .set(&oracles_key, &subject_oracles);
        }
        env.storage().persistent().extend_ttl(
            &oracles_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        // Collect fresh attestations from currently whitelisted oracles
        let max_age = get_max_age_secs(&env);
        let mut tx_vals = Vec::new(&env);
        let mut cred_vals = Vec::new(&env);
        let mut gov_vals = Vec::new(&env);
        let mut age_vals = Vec::new(&env);
        let mut defi_vals = Vec::new(&env);

        for o in subject_oracles.iter() {
            let is_trusted: bool = env
                .storage()
                .instance()
                .get(&DataKey::Oracle(o.clone()))
                .unwrap_or(false);
            if !is_trusted {
                continue;
            }
            let k = DataKey::Attestation(subject.clone(), o);
            if let Some(a) = env
                .storage()
                .persistent()
                .get::<DataKey, OracleAttestation>(&k)
            {
                if now.saturating_sub(a.attested_at) <= max_age {
                    tx_vals.push_back(a.signals.tx_volume);
                    cred_vals.push_back(a.signals.credential_count);
                    gov_vals.push_back(a.signals.governance_votes);
                    age_vals.push_back(a.signals.account_age_days);
                    defi_vals.push_back(a.signals.defi_interactions);
                }
            }
        }

        let fresh_count = tx_vals.len();
        let quorum = get_min_quorum(&env);
        if fresh_count < quorum {
            env.events()
                .publish((symbol_short!("attest"),), (oracle, subject, fresh_count));
            return Ok(());
        }

        let (m_tx, s_tx) = median_and_spread(&mut tx_vals);
        let (m_cred, s_cred) = median_and_spread(&mut cred_vals);
        let (m_gov, s_gov) = median_and_spread(&mut gov_vals);
        let (m_age, s_age) = median_and_spread(&mut age_vals);
        let (m_defi, s_defi) = median_and_spread(&mut defi_vals);

        let max_diff = get_max_disagreement(&env);
        if s_tx > max_diff
            || s_cred > max_diff
            || s_gov > max_diff
            || s_age > max_diff
            || s_defi > max_diff
        {
            env.events().publish(
                (symbol_short!("disagree"),),
                (subject.clone(), oracle.clone()),
            );
        }

        let aggregated = Signals {
            tx_volume: m_tx,
            credential_count: m_cred,
            governance_votes: m_gov,
            account_age_days: m_age,
            defi_interactions: m_defi,
            updated_at: now,
        };
        let key = DataKey::Signals(subject.clone());
        env.storage().persistent().set(&key, &aggregated);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        let computed = Self::compute(&aggregated);
        env.events()
            .publish((symbol_short!("update"),), (oracle, subject, computed));
        Ok(())
    }

    /// Freeze a subject's score due to a dispute. Callable by the subject or admin.
    pub fn dispute_score(env: Env, caller: Address, subject: Address) -> Result<(), Error> {
        caller.require_auth();
        extend_instance(&env);
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotFound)?;
        if caller != subject && caller != admin {
            return Err(Error::Unauthorized);
        }
        let dkey = DataKey::Dispute(subject.clone());
        env.storage().persistent().set(&dkey, &true);
        env.storage()
            .persistent()
            .extend_ttl(&dkey, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        env.events()
            .publish((symbol_short!("dispute"),), (caller, subject));
        Ok(())
    }

    /// Resolve a dispute (admin/governance only). Optionally clears stale signals.
    pub fn resolve_dispute(env: Env, subject: Address, clear_signals: bool) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .persistent()
            .remove(&DataKey::Dispute(subject.clone()));
        if clear_signals {
            env.storage()
                .persistent()
                .remove(&DataKey::Signals(subject.clone()));
        }
        env.events()
            .publish((symbol_short!("resolve"),), (subject, clear_signals));
        Ok(())
    }

    pub fn is_disputed(env: Env, subject: Address) -> bool {
        extend_instance(&env);
        let key = DataKey::Dispute(subject);
        let disputed = env.storage().persistent().get(&key).unwrap_or(false);
        if disputed {
            env.storage().persistent().extend_ttl(
                &key,
                PERSISTENT_TTL_THRESHOLD,
                PERSISTENT_TTL_BUMP,
            );
        }
        disputed
    }

    /// Returns the computed reputation score [0, 1000] with freshness decay applied.
    pub fn score(env: Env, subject: Address) -> u32 {
        extend_instance(&env);
        if Self::is_disputed(env.clone(), subject.clone()) {
            return 0;
        }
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
            None => return 0,
        };

        let raw = Self::compute(&signals);
        let max_age = get_max_age_secs(&env);
        let now = env.ledger().timestamp();
        let age = now.saturating_sub(signals.updated_at);
        if age <= max_age {
            raw
        } else if age >= max_age.saturating_mul(2) {
            0
        } else {
            let remaining = max_age.saturating_mul(2).saturating_sub(age);
            ((raw as u64).saturating_mul(remaining) / max_age) as u32
        }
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

    pub fn get_attestation(
        env: Env,
        subject: Address,
        oracle: Address,
    ) -> Result<OracleAttestation, Error> {
        extend_instance(&env);
        let key = DataKey::Attestation(subject, oracle);
        let att: OracleAttestation = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(att)
    }

    pub fn subject_oracles(env: Env, subject: Address) -> Vec<Address> {
        extend_instance(&env);
        let key = DataKey::SubjectOracles(subject);
        match env.storage().persistent().get(&key) {
            Some(v) => {
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                v
            }
            None => Vec::new(&env),
        }
    }

    pub fn extend_signals_ttl(env: Env, subject: Address) -> Result<(), Error> {
        extend_instance(&env);
        let key = DataKey::Signals(subject);
        if !env.storage().persistent().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(())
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
    use soroban_sdk::testutils::{Address as _, Ledger};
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

    #[test]
    fn three_oracle_quorum_and_median_filters_outlier() {
        let (env, admin, o1, client) = setup();
        assert_eq!(client.admin(), admin);
        let o2 = Address::generate(&env);
        let o3 = Address::generate(&env);
        client.add_oracle(&o2);
        client.add_oracle(&o3);
        client.set_min_quorum(&3u32);

        let user = Address::generate(&env);
        // 1st and 2nd attestations do not finalize score yet
        client.submit_signals(&o1, &user, &40, &40, &40, &40, &40);
        assert_eq!(client.score(&user), 0);
        client.submit_signals(&o2, &user, &50, &50, &50, &50, &50);
        assert_eq!(client.score(&user), 0);

        // 3rd oracle is maliciously high (100), median must be 50 -> score 500
        client.submit_signals(&o3, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 500);
        assert_eq!(client.subject_oracles(&user).len(), 3);
        assert_eq!(client.get_attestation(&user, &o2).signals.tx_volume, 50);
    }

    #[test]
    fn stale_attestations_excluded_and_score_decays() {
        let (env, _admin, o1, client) = setup();
        env.ledger().with_mut(|li| li.timestamp = 1_000);
        client.set_max_age_secs(&100u64);
        let user = Address::generate(&env);

        client.submit_signals(&o1, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        // At t = 1150 (age = 150, halfway through decay window 100..200) -> 500
        env.ledger().with_mut(|li| li.timestamp = 1_150);
        assert_eq!(client.score(&user), 500);

        // At t = 1200 (age = 200 >= 2 * max_age) -> 0
        env.ledger().with_mut(|li| li.timestamp = 1_200);
        assert_eq!(client.score(&user), 0);
    }

    #[test]
    fn dispute_freezes_score_and_blocks_updates_until_resolved() {
        let (env, _admin, o1, client) = setup();
        let user = Address::generate(&env);
        client.submit_signals(&o1, &user, &80, &80, &80, &80, &80);
        assert_eq!(client.score(&user), 800);

        client.dispute_score(&user, &user);
        assert!(client.is_disputed(&user));
        assert_eq!(client.score(&user), 0);
        assert_eq!(
            client.try_submit_signals(&o1, &user, &100, &100, &100, &100, &100),
            Err(Ok(Error::Disputed))
        );

        client.resolve_dispute(&user, &false);
        assert!(!client.is_disputed(&user));
        assert_eq!(client.score(&user), 800);
    }
}
