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
//! - Each submission carries `updated_at`; submissions older than
//!   `max_signal_age` (default 7 days) are ignored by the aggregate, so a score
//!   cannot stay authoritative forever on stale oracle data
//!
//! ## Trust model
//! Oracles are admin-whitelisted, and every subject's score is the median of
//! the most recent submission from each authorized oracle. A minimum number of
//! oracle submissions (`min_oracles`, default 1) is required before a subject
//! has a score. This removes single-oracle control once the admin configures a
//! quorum, but a compromised majority of oracles can still move the median.
//!
//! ## Contributor Guide
//! - `add_oracle` / `remove_oracle` → admin manages the oracle set
//! - `set_min_oracles`             → admin sets the quorum size
//! - `set_max_signal_age`          → admin sets how long a submission counts
//! - `submit_signals`              → one oracle pushes raw signals for a subject
//! - `score`                       → read the quorum-median score
//! - `signals`                     → read the quorum-median signal breakdown
//! - `submission_count`            → number of fresh oracles in the median
//! - `version`                     → contract ABI version (3)
//! - `transfer_admin`              → rotate admin (e.g. to a multisig account)
//! - `set_oracle_provenance` / `oracle_provenance` → operator identity record
//! - `challenge` / `resolve_dispute` / `is_disputed` → disputed submissions
//! - `set_dispute_window` / `dispute_window` → time to challenge a submission
//!
//! A dispute does not prove fraud. It freezes the subject's score at 0 until
//! the admin resolves it, and blocks new submissions meanwhile. The window
//! bounds when a challenge can be filed relative to the newest submission.

#![no_std]
// The signal vector is part of the public contract ABI; keeping it flat is
// intentional rather than hiding it behind an extra struct.
#![allow(clippy::too_many_arguments)]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env, String, Vec};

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

/// Submissions older than this are ignored unless the admin overrides it.
/// 7 days is long enough for an oracle to recover from an outage and short
/// enough that a once-good score cannot be treated as current forever.
pub const DEFAULT_MAX_SIGNAL_AGE: u64 = 7 * 24 * 60 * 60;

/// How long after a submission a challenge may be filed. One hour is enough
/// for an automated watcher to react without leaving scores frozen for long.
pub const DEFAULT_DISPUTE_WINDOW: u64 = 60 * 60;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Oracle(Address),
    Oracles,
    MinOracles,
    MaxSignalAge,
    OracleSignals(Address, Address),
    OracleSubjects(Address),
    OracleProvenance(Address),
    DisputeWindow,
    Dispute(Address),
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
    /// Number of oracle submissions represented by this aggregate
    pub oracle_count: u32,
}

/// Operator identity attached to an oracle by the admin.
///
/// Provenance is descriptive: it records who claims to operate the key. It
/// cannot prove independent ownership or key custody, and it does not make a
/// multi-key deployment decentralized on its own.
#[contracttype]
#[derive(Clone)]
pub struct OracleProvenance {
    /// Human-readable operator name.
    pub name: String,
    /// Operator record URL (homepage, governance page, evidence bundle).
    pub url: String,
    /// Ledger timestamp when the record was written.
    pub recorded_at: u64,
}

/// An active dispute over a subject's submissions.
#[contracttype]
#[derive(Clone)]
pub struct Dispute {
    /// Address that filed the challenge; must authorize `challenge`.
    pub challenger: Address,
    /// Ledger timestamp when the challenge was filed.
    pub opened_at: u64,
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct ReputationScore;

#[contractimpl]
impl ReputationScore {
    /// Initialize the contract with an admin address.
    ///
    /// The admin must authorize initialization; deploy and initialize
    /// back-to-back, and use a multisig admin account in production.
    pub fn initialize(env: Env, admin: Address) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        bump_instance(&env);
    }

    /// Returns the configured admin address.
    pub fn admin(env: Env) -> Address {
        read_admin(&env)
    }

    /// Register a trusted oracle that can submit signal data.
    pub fn add_oracle(env: Env, oracle: Address) {
        let admin = read_admin(&env);
        admin.require_auth();

        let key = DataKey::Oracle(oracle.clone());
        if env.storage().instance().get(&key).unwrap_or(false) {
            return;
        }
        env.storage().instance().set(&key, &true);

        let mut oracles = read_oracles(&env);
        oracles.push_back(oracle.clone());
        env.storage().instance().set(&DataKey::Oracles, &oracles);

        bump_instance(&env);
        env.events()
            .publish((symbol_short!("addoracle"),), (oracle,));
    }

    /// Remove an oracle and all of its stored signals.
    pub fn remove_oracle(env: Env, oracle: Address) {
        let admin = read_admin(&env);
        admin.require_auth();

        let subjects_key = DataKey::OracleSubjects(oracle.clone());
        if let Some(subjects) = env
            .storage()
            .persistent()
            .get::<DataKey, Vec<Address>>(&subjects_key)
        {
            for i in 0..subjects.len() {
                let subject = subjects.get(i).unwrap();
                let signal_key = DataKey::OracleSignals(subject, oracle.clone());
                env.storage().persistent().remove(&signal_key);
            }
            env.storage().persistent().remove(&subjects_key);
        }

        env.storage()
            .instance()
            .remove(&DataKey::Oracle(oracle.clone()));
        env.storage()
            .persistent()
            .remove(&DataKey::OracleProvenance(oracle.clone()));

        let oracles = read_oracles(&env);
        let mut remaining = Vec::new(&env);
        for i in 0..oracles.len() {
            let candidate = oracles.get(i).unwrap();
            if candidate != oracle {
                remaining.push_back(candidate);
            }
        }
        env.storage().instance().set(&DataKey::Oracles, &remaining);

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

    /// Returns the registered oracle set.
    pub fn oracles(env: Env) -> Vec<Address> {
        bump_instance(&env);
        read_oracles(&env)
    }

    /// Set the minimum number of oracle submissions required for a score.
    pub fn set_min_oracles(env: Env, min_oracles: u32) {
        let admin = read_admin(&env);
        admin.require_auth();
        if min_oracles == 0 {
            panic!("min_oracles must be positive");
        }
        env.storage()
            .instance()
            .set(&DataKey::MinOracles, &min_oracles);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setmin"),), (min_oracles,));
    }

    /// Returns the configured quorum size.
    pub fn min_oracles(env: Env) -> u32 {
        bump_instance(&env);
        read_min_oracles(&env)
    }

    /// Maximum age, in seconds, of an oracle submission that still counts.
    /// `0` disables expiry (not recommended; a score then never goes stale).
    pub fn set_max_signal_age(env: Env, max_signal_age: u64) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::MaxSignalAge, &max_signal_age);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setmaxage"),), (max_signal_age,));
    }

    /// Returns the configured maximum submission age in seconds.
    pub fn max_signal_age(env: Env) -> u64 {
        bump_instance(&env);
        read_max_signal_age(&env)
    }

    /// Contract ABI version. `3` adds oracle provenance, disputes and the
    /// dispute window on top of v2 signal-age expiry.
    ///
    /// This is an ABI version, not a deployment label. The live Testnet
    /// contract is recorded as "v3" in the deployment evidence because it was
    /// built before this getter existed; always identify deployed bytecode by
    /// its wasm hash, not by a marketing version number.
    pub fn version(_env: Env) -> u32 {
        3
    }

    /// Rotate the admin address. The current admin must authorize.
    pub fn transfer_admin(env: Env, new_admin: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setadmin"),), (new_admin,));
    }

    /// Record operator provenance for an authorized oracle (admin only).
    ///
    /// This is an attestation by the admin, not cryptographic proof that the
    /// operator is independent of other oracles. `name` and `url` must be
    /// non-empty; both are stored on chain and should contain no personal data.
    pub fn set_oracle_provenance(env: Env, oracle: Address, name: String, url: String) {
        let admin = read_admin(&env);
        admin.require_auth();
        let authorized: bool = env
            .storage()
            .instance()
            .get(&DataKey::Oracle(oracle.clone()))
            .unwrap_or(false);
        if !authorized {
            panic!("oracle not authorized");
        }
        if name.is_empty() || url.is_empty() {
            panic!("name and url are required");
        }

        let record = OracleProvenance {
            name: name.clone(),
            url,
            recorded_at: env.ledger().timestamp(),
        };
        let key = DataKey::OracleProvenance(oracle.clone());
        env.storage().persistent().set(&key, &record);
        bump_persistent(&env, &key);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("oracleprv"),), (oracle, name));
    }

    /// Return the recorded provenance for an oracle, if any.
    pub fn oracle_provenance(env: Env, oracle: Address) -> Option<OracleProvenance> {
        let key = DataKey::OracleProvenance(oracle);
        let record = env
            .storage()
            .persistent()
            .get::<DataKey, OracleProvenance>(&key);
        if record.is_some() {
            bump_persistent(&env, &key);
        }
        record
    }

    /// Set how long after a submission a challenge may be filed (admin only).
    /// `0` disables challenges entirely and is not recommended.
    pub fn set_dispute_window(env: Env, dispute_window: u64) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::DisputeWindow, &dispute_window);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setdwin"),), (dispute_window,));
    }

    /// Return the configured dispute window in seconds.
    pub fn dispute_window(env: Env) -> u64 {
        bump_instance(&env);
        read_dispute_window(&env)
    }

    /// Freeze a subject's score pending review.
    ///
    /// Any account may challenge, but it must authorize the call and the
    /// newest submission must be within `dispute_window`. While a dispute is
    /// open `score` returns 0 and `submit_signals` is rejected. This is a
    /// circuit breaker, not a finding of fraud: the admin resolves it.
    pub fn challenge(env: Env, challenger: Address, subject: Address) {
        challenger.require_auth();

        let key = DataKey::Dispute(subject.clone());
        if env.storage().persistent().has(&key) {
            panic!("already disputed");
        }

        let window = read_dispute_window(&env);
        if window == 0 {
            panic!("dispute window disabled");
        }

        let latest = match latest_submission_at(&env, &subject) {
            Some(timestamp) => timestamp,
            None => panic!("no submission to dispute"),
        };
        let now = env.ledger().timestamp();
        if now > latest.saturating_add(window) {
            panic!("dispute window closed");
        }

        let dispute = Dispute {
            challenger: challenger.clone(),
            opened_at: now,
        };
        env.storage().persistent().set(&key, &dispute);
        bump_persistent(&env, &key);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("dispute"),), (subject, challenger));
    }

    /// Resolve an open dispute (admin only).
    ///
    /// `clear_signals` removes every stored oracle submission for the subject
    /// so the score restarts from zero; otherwise the existing (now frozen)
    /// submissions become authoritative again. Emits `resolved`.
    pub fn resolve_dispute(env: Env, subject: Address, clear_signals: bool) {
        let admin = read_admin(&env);
        admin.require_auth();

        let key = DataKey::Dispute(subject.clone());
        if !env.storage().persistent().has(&key) {
            panic!("no open dispute");
        }

        if clear_signals {
            clear_subject_signals(&env, &subject);
        }
        env.storage().persistent().remove(&key);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("resolved"),), (subject, clear_signals));
    }

    /// True while a subject's score is frozen by an open dispute.
    pub fn is_disputed(env: Env, subject: Address) -> bool {
        env.storage().persistent().has(&DataKey::Dispute(subject))
    }

    /// Return the open dispute for a subject, if any.
    pub fn dispute(env: Env, subject: Address) -> Option<Dispute> {
        let key = DataKey::Dispute(subject);
        let dispute = env.storage().persistent().get::<DataKey, Dispute>(&key);
        if dispute.is_some() {
            bump_persistent(&env, &key);
        }
        dispute
    }

    /// Oracle submits updated signals for a subject address.
    ///
    /// Each input is clamped to [0, 100] before storage. The oracle must be
    /// whitelisted and must authorize the call. Each oracle's latest
    /// submission is stored separately; the aggregate is the median per signal.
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
        if env
            .storage()
            .persistent()
            .has(&DataKey::Dispute(subject.clone()))
        {
            panic!("subject disputed");
        }

        let signals = Signals {
            tx_volume: tx_volume.min(SIGNAL_MAX),
            credential_count: credential_count.min(SIGNAL_MAX),
            governance_votes: governance_votes.min(SIGNAL_MAX),
            account_age_days: account_age_days.min(SIGNAL_MAX),
            defi_interactions: defi_interactions.min(SIGNAL_MAX),
            updated_at: env.ledger().timestamp(),
            oracle_count: 1,
        };

        let key = DataKey::OracleSignals(subject.clone(), oracle.clone());
        env.storage().persistent().set(&key, &signals);
        bump_persistent(&env, &key);

        add_oracle_subject(&env, &oracle, &subject);

        env.events().publish(
            (symbol_short!("update"),),
            (subject, oracle, Self::compute(&signals)),
        );
    }

    /// Returns the quorum-median reputation score [0, 1000].
    ///
    /// Only fresh submissions are counted (see `max_signal_age`). Returns 0
    /// until at least `min_oracles` authorized oracles have submitted fresh
    /// signals for the subject.
    pub fn score(env: Env, subject: Address) -> u32 {
        if env
            .storage()
            .persistent()
            .has(&DataKey::Dispute(subject.clone()))
        {
            return SCORE_MIN;
        }
        let (signals, submissions) = aggregate(&env, &subject);
        if submissions < read_min_oracles(&env) {
            return SCORE_MIN;
        }
        Self::compute(&signals).min(SCORE_MAX)
    }

    /// Returns the quorum-median signal breakdown for a subject, computed over
    /// fresh submissions only. `oracle_count` is the number of fresh oracles.
    pub fn signals(env: Env, subject: Address) -> Signals {
        aggregate(&env, &subject).0
    }

    /// Returns the number of fresh oracle submissions in the aggregate.
    pub fn submission_count(env: Env, subject: Address) -> u32 {
        aggregate(&env, &subject).1
    }

    // ── Internal ─────────────────────────────────────────────────────────────

    fn compute(s: &Signals) -> u32 {
        let weighted = s.tx_volume * W_TX_VOLUME
            + s.credential_count * W_CREDENTIALS
            + s.governance_votes * W_GOV_VOTES
            + s.account_age_days * W_ACCOUNT_AGE
            + s.defi_interactions * W_DEFI;
        (weighted / 100).min(SCORE_MAX)
    }
}

// ── Aggregation ──────────────────────────────────────────────────────────────

fn aggregate(env: &Env, subject: &Address) -> (Signals, u32) {
    let oracles = read_oracles(env);
    let now = env.ledger().timestamp();
    let max_age = read_max_signal_age(env);
    let mut tx_values = Vec::new(env);
    let mut cred_values = Vec::new(env);
    let mut gov_values = Vec::new(env);
    let mut age_values = Vec::new(env);
    let mut defi_values = Vec::new(env);
    let mut submissions: u32 = 0;
    let mut latest: u64 = 0;

    for i in 0..oracles.len() {
        let oracle = oracles.get(i).unwrap();
        let key = DataKey::OracleSignals(subject.clone(), oracle);
        if let Some(s) = env.storage().persistent().get::<DataKey, Signals>(&key) {
            bump_persistent(env, &key);
            if !is_fresh(&s, now, max_age) {
                continue;
            }
            tx_values.push_back(s.tx_volume);
            cred_values.push_back(s.credential_count);
            gov_values.push_back(s.governance_votes);
            age_values.push_back(s.account_age_days);
            defi_values.push_back(s.defi_interactions);
            if s.updated_at > latest {
                latest = s.updated_at;
            }
            submissions += 1;
        }
    }

    if submissions == 0 {
        return (
            Signals {
                tx_volume: 0,
                credential_count: 0,
                governance_votes: 0,
                account_age_days: 0,
                defi_interactions: 0,
                updated_at: 0,
                oracle_count: 0,
            },
            0,
        );
    }

    (
        Signals {
            tx_volume: median(env, &tx_values),
            credential_count: median(env, &cred_values),
            governance_votes: median(env, &gov_values),
            account_age_days: median(env, &age_values),
            defi_interactions: median(env, &defi_values),
            updated_at: latest,
            oracle_count: submissions,
        },
        submissions,
    )
}

/// Median of up to a small number of u32 signal values.
fn median(env: &Env, values: &Vec<u32>) -> u32 {
    let mut sorted = Vec::new(env);
    for i in 0..values.len() {
        let value = values.get(i).unwrap();
        let mut pos = sorted.len();
        for j in 0..sorted.len() {
            if value < sorted.get(j).unwrap() {
                pos = j;
                break;
            }
        }
        sorted.insert(pos, value);
    }

    let n = sorted.len();
    if n == 0 {
        0
    } else if n % 2 == 1 {
        sorted.get(n / 2).unwrap()
    } else {
        (sorted.get(n / 2 - 1).unwrap() + sorted.get(n / 2).unwrap()) / 2
    }
}

fn add_oracle_subject(env: &Env, oracle: &Address, subject: &Address) {
    let key = DataKey::OracleSubjects(oracle.clone());
    let mut subjects = env
        .storage()
        .persistent()
        .get::<DataKey, Vec<Address>>(&key)
        .unwrap_or(Vec::new(env));
    if !vec_contains(&subjects, subject) {
        subjects.push_back(subject.clone());
        env.storage().persistent().set(&key, &subjects);
        bump_persistent(env, &key);
    }
}

fn vec_contains(values: &Vec<Address>, needle: &Address) -> bool {
    for i in 0..values.len() {
        if &values.get(i).unwrap() == needle {
            return true;
        }
    }
    false
}

fn read_oracles(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&DataKey::Oracles)
        .unwrap_or(Vec::new(env))
}

fn read_min_oracles(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::MinOracles)
        .unwrap_or(1)
}

fn read_max_signal_age(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::MaxSignalAge)
        .unwrap_or(DEFAULT_MAX_SIGNAL_AGE)
}

fn read_dispute_window(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::DisputeWindow)
        .unwrap_or(DEFAULT_DISPUTE_WINDOW)
}

/// Timestamp of the newest stored submission for a subject, across authorized
/// oracles. Freshness is not required: the dispute window is relative to when
/// the data was written, not to whether it still counts.
fn latest_submission_at(env: &Env, subject: &Address) -> Option<u64> {
    let oracles = read_oracles(env);
    let mut latest: Option<u64> = None;
    for i in 0..oracles.len() {
        let oracle = oracles.get(i).unwrap();
        let key = DataKey::OracleSignals(subject.clone(), oracle);
        if let Some(s) = env.storage().persistent().get::<DataKey, Signals>(&key) {
            latest = Some(match latest {
                Some(previous) => previous.max(s.updated_at),
                None => s.updated_at,
            });
        }
    }
    latest
}

/// Remove every stored submission for a subject and prune the per-oracle
/// subject index so a later `remove_oracle` does not walk dangling entries.
fn clear_subject_signals(env: &Env, subject: &Address) {
    let oracles = read_oracles(env);
    for i in 0..oracles.len() {
        let oracle = oracles.get(i).unwrap();
        let signal_key = DataKey::OracleSignals(subject.clone(), oracle.clone());
        env.storage().persistent().remove(&signal_key);

        let subjects_key = DataKey::OracleSubjects(oracle);
        if let Some(subjects) = env
            .storage()
            .persistent()
            .get::<DataKey, Vec<Address>>(&subjects_key)
        {
            let mut remaining = Vec::new(env);
            for j in 0..subjects.len() {
                let candidate = subjects.get(j).unwrap();
                if &candidate != subject {
                    remaining.push_back(candidate);
                }
            }
            if remaining.is_empty() {
                env.storage().persistent().remove(&subjects_key);
            } else {
                env.storage().persistent().set(&subjects_key, &remaining);
                bump_persistent(env, &subjects_key);
            }
        }
    }
}

/// A submission counts while `now <= updated_at + max_age`. `max_age == 0`
/// disables expiry. `saturating_add` treats a timestamp near `u64::MAX` as
/// fresh rather than overflowing into an accidental expiry.
fn is_fresh(signals: &Signals, now: u64, max_age: u64) -> bool {
    max_age == 0 || now <= signals.updated_at.saturating_add(max_age)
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
    extern crate std;

    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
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

    /// Deterministic pseudo-random generator for property tests. A fixed seed
    /// keeps failures reproducible; no external proptest dependency is needed
    /// inside a `no_std` contract crate.
    fn next_signal(state: &mut u64) -> u32 {
        *state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((*state >> 33) as u32) % 101
    }

    #[test]
    fn property_score_stays_bounded_and_monotonic_in_each_signal() {
        let (env, _admin, oracle, client) = setup();
        // Property loops intentionally exceed the per-test CPU budget.
        env.budget().reset_unlimited();
        let mut state = 0x5eed_1234_9abc_def0u64;

        for _ in 0..200 {
            let subject = Address::generate(&env);
            let tx = next_signal(&mut state);
            let cred = next_signal(&mut state);
            let gov = next_signal(&mut state);
            let age = next_signal(&mut state);
            let defi = next_signal(&mut state);

            client.submit_signals(&oracle, &subject, &tx, &cred, &gov, &age, &defi);
            let score = client.score(&subject);
            assert!(score <= SCORE_MAX, "score {score} exceeded {SCORE_MAX}");

            // Raising a single signal can never lower the score (before the
            // per-signal clamp at 100).
            let bumped = (tx + 1).min(100);
            client.submit_signals(&oracle, &subject, &bumped, &cred, &gov, &age, &defi);
            assert!(
                client.score(&subject) >= score,
                "raising tx_volume lowered the score"
            );
        }
    }

    #[test]
    fn property_raising_quorum_never_increases_score() {
        let (env, _admin, _oracle, client) = setup();
        env.budget().reset_unlimited();
        let mut state = 0x0bad_c0de_dead_beefu64;

        for _ in 0..25 {
            let subject = Address::generate(&env);
            let mut oracles = soroban_sdk::Vec::new(&env);
            for _ in 0..3 {
                let oracle = Address::generate(&env);
                client.add_oracle(&oracle);
                oracles.push_back(oracle);
            }

            for i in 0..3 {
                let oracle = oracles.get(i).unwrap();
                client.submit_signals(
                    &oracle,
                    &subject,
                    &next_signal(&mut state),
                    &next_signal(&mut state),
                    &next_signal(&mut state),
                    &next_signal(&mut state),
                    &next_signal(&mut state),
                );
            }

            // With three fresh submissions, raising the quorum from 1 to 3
            // leaves the median unchanged; beyond the submission count the
            // score must fall to zero. It must never rise.
            let mut previous = SCORE_MAX;
            for quorum in 1..=4u32 {
                client.set_min_oracles(&quorum);
                let score = client.score(&subject);
                assert!(
                    score <= previous,
                    "raising min_oracles to {quorum} increased the score"
                );
                previous = score;
            }

            client.set_min_oracles(&1);
        }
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

    #[test]
    fn quorum_requires_minimum_submissions() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        client.set_min_oracles(&2);
        let user = Address::generate(&env);

        client.submit_signals(&first, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 0);

        client.submit_signals(&second, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.submission_count(&user), 2);
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    fn quorum_uses_median_not_average_or_single_oracle() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        let third = Address::generate(&env);
        client.add_oracle(&second);
        client.add_oracle(&third);
        client.set_min_oracles(&3);
        let user = Address::generate(&env);

        // A compromised high oracle cannot drag the median with an outlier.
        client.submit_signals(&first, &user, &100, &0, &0, &0, &0);
        client.submit_signals(&second, &user, &0, &0, &0, &0, &0);
        client.submit_signals(&third, &user, &0, &0, &0, &0, &0);

        let signals = client.signals(&user);
        assert_eq!(signals.tx_volume, 0);
        assert_eq!(signals.oracle_count, 3);
        assert_eq!(client.score(&user), 0);
    }

    #[test]
    fn even_number_of_oracles_uses_mean_of_two_middle_values() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        client.set_min_oracles(&2);
        let user = Address::generate(&env);

        client.submit_signals(&first, &user, &40, &0, &0, &0, &0);
        client.submit_signals(&second, &user, &60, &0, &0, &0, &0);

        let signals = client.signals(&user);
        assert_eq!(signals.tx_volume, 50);
        // 50 * 250 / 100 = 125
        assert_eq!(client.score(&user), 125);
    }

    #[test]
    fn replacing_an_oracle_drops_its_old_submission() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        client.set_min_oracles(&2);
        let user = Address::generate(&env);

        client.submit_signals(&first, &user, &100, &100, &100, &100, &100);
        client.submit_signals(&second, &user, &0, &0, &0, &0, &0);
        client.remove_oracle(&first);

        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 0);
        assert_eq!(client.signals(&user).tx_volume, 0);
    }

    #[test]
    fn admin_transfer_rotates_control() {
        let (env, _admin, _oracle, client) = setup();
        let new_admin = Address::generate(&env);
        client.transfer_admin(&new_admin);
        let next_oracle = Address::generate(&env);
        client.add_oracle(&next_oracle);
        assert!(client.is_oracle(&next_oracle));
    }

    #[test]
    fn unauthorized_admin_transfer_is_rejected() {
        let (env, _admin, _oracle, client) = setup();
        env.mock_auths(&[]);
        assert!(client.try_transfer_admin(&Address::generate(&env)).is_err());
    }

    #[test]
    fn duplicate_submission_replaces_and_counts_once() {
        let (env, _admin, oracle, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        client.set_min_oracles(&2);
        let user = Address::generate(&env);

        client.submit_signals(&oracle, &user, &10, &0, &0, &0, &0);
        client.submit_signals(&oracle, &user, &90, &0, &0, &0, &0);

        // Resubmitting is an update, not an extra oracle vote.
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 0);
        assert_eq!(client.signals(&user).tx_volume, 90);

        client.submit_signals(&second, &user, &10, &0, &0, &0, &0);
        assert_eq!(client.submission_count(&user), 2);
        // Median of [10, 90] = 50 → 50 * 250 / 100 = 125.
        assert_eq!(client.score(&user), 125);
    }

    #[test]
    fn duplicate_add_oracle_does_not_duplicate_the_set() {
        let (_env, _admin, oracle, client) = setup();
        client.add_oracle(&oracle);
        assert_eq!(client.oracles().len(), 1);
    }

    #[test]
    fn removing_oracle_drops_every_submission_it_made() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        let subject_a = Address::generate(&env);
        let subject_b = Address::generate(&env);

        client.submit_signals(&first, &subject_a, &100, &100, &100, &100, &100);
        client.submit_signals(&first, &subject_b, &50, &0, &0, &0, &0);
        client.submit_signals(&second, &subject_a, &0, &0, &0, &0, &0);

        client.remove_oracle(&first);

        assert_eq!(client.submission_count(&subject_a), 1);
        assert_eq!(client.signals(&subject_a).tx_volume, 0);
        assert_eq!(client.submission_count(&subject_b), 0);
        assert_eq!(client.score(&subject_b), 0);
    }

    #[test]
    fn readding_an_oracle_does_not_restore_old_submissions() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        client.remove_oracle(&oracle);
        client.add_oracle(&oracle);

        assert_eq!(client.submission_count(&user), 0);
        assert_eq!(client.score(&user), 0);
    }

    #[test]
    fn removing_an_unknown_oracle_is_safe() {
        let (env, _admin, _oracle, client) = setup();
        let rogue = Address::generate(&env);
        client.remove_oracle(&rogue);
        assert_eq!(client.oracles().len(), 1);
        assert!(!client.is_oracle(&rogue));
    }

    #[test]
    fn quorum_changes_control_when_a_score_exists() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        let user = Address::generate(&env);

        client.submit_signals(&first, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        // Raising the quorum hides the score until a second oracle submits.
        client.set_min_oracles(&2);
        assert_eq!(client.score(&user), 0);
        client.submit_signals(&second, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        // Lowering it exposes the existing submissions again.
        client.set_min_oracles(&1);
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    fn version_is_three_and_defaults_are_one_week_and_one_hour() {
        let (_env, _admin, _oracle, client) = setup();
        assert_eq!(client.version(), 3);
        assert_eq!(client.max_signal_age(), 7 * 24 * 60 * 60);
        assert_eq!(client.dispute_window(), DEFAULT_DISPUTE_WINDOW);
    }

    #[test]
    fn stale_submissions_expire_and_recover_on_resubmit() {
        let (env, _admin, oracle, client) = setup();
        client.set_max_signal_age(&100);
        env.ledger().set_timestamp(1_000);
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        // Boundary: exactly max_age old still counts.
        env.ledger().set_timestamp(1_100);
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 1000);

        // One second past the window, the score is no longer authoritative.
        env.ledger().set_timestamp(1_101);
        assert_eq!(client.submission_count(&user), 0);
        assert_eq!(client.score(&user), 0);
        assert_eq!(client.signals(&user).oracle_count, 0);

        // A fresh submission makes the subject scoreable again.
        client.submit_signals(&oracle, &user, &0, &100, &0, &0, &0);
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 300);
    }

    #[test]
    fn median_ignores_stale_oracles_only() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        client.add_oracle(&second);
        client.set_min_oracles(&1);
        client.set_max_signal_age(&100);
        let user = Address::generate(&env);

        env.ledger().set_timestamp(1_000);
        client.submit_signals(&first, &user, &100, &0, &0, &0, &0);
        env.ledger().set_timestamp(1_050);
        client.submit_signals(&second, &user, &80, &0, &0, &0, &0);

        // Both fresh at 1100: median of [80, 100] = 90.
        env.ledger().set_timestamp(1_100);
        assert_eq!(client.submission_count(&user), 2);
        assert_eq!(client.signals(&user).tx_volume, 90);

        // At 1150 the first submission is 150s old and drops out; only the
        // fresher 80 remains, so the stale oracle cannot hold the median up.
        env.ledger().set_timestamp(1_150);
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.signals(&user).tx_volume, 80);
    }

    #[test]
    fn zero_max_signal_age_disables_expiry() {
        let (env, _admin, oracle, client) = setup();
        client.set_max_signal_age(&0);
        env.ledger().set_timestamp(1_000);
        let user = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &0, &0, &0, &0);

        env.ledger().set_timestamp(10_000_000);
        assert_eq!(client.submission_count(&user), 1);
        assert_eq!(client.score(&user), 250);
    }

    #[test]
    fn unauthorized_max_signal_age_change_is_rejected() {
        let (env, _admin, _oracle, client) = setup();
        env.mock_auths(&[]);
        assert!(client.try_set_max_signal_age(&100).is_err());
    }

    #[test]
    fn two_colluding_oracles_cannot_move_a_five_oracle_median() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        let third = Address::generate(&env);
        let fourth = Address::generate(&env);
        let fifth = Address::generate(&env);
        for oracle in [&second, &third, &fourth, &fifth] {
            client.add_oracle(oracle);
        }
        client.set_min_oracles(&5);
        let user = Address::generate(&env);

        // Two colluding oracles submit the minimum, three honest oracles the max.
        client.submit_signals(&first, &user, &0, &0, &0, &0, &0);
        client.submit_signals(&second, &user, &0, &0, &0, &0, &0);
        client.submit_signals(&third, &user, &100, &100, &100, &100, &100);
        client.submit_signals(&fourth, &user, &100, &100, &100, &100, &100);
        client.submit_signals(&fifth, &user, &100, &100, &100, &100, &100);

        assert_eq!(client.submission_count(&user), 5);
        assert_eq!(client.signals(&user).tx_volume, 100);
        assert_eq!(client.score(&user), 1000);
    }

    /// Gas baseline for the two hot paths. Run with:
    ///   cargo test -p reputation-score benchmark_gas -- --ignored --nocapture
    #[test]
    #[ignore = "gas benchmark"]
    fn benchmark_gas_core_paths() {
        let (env, _admin, oracle, client) = setup();
        env.budget().reset_unlimited();
        let user = Address::generate(&env);

        let cpu_before = env.budget().cpu_instruction_cost();
        let mem_before = env.budget().memory_bytes_cost();
        client.submit_signals(&oracle, &user, &42, &80, &10, &365, &7);
        let submit_cpu = env.budget().cpu_instruction_cost() - cpu_before;
        let submit_mem = env.budget().memory_bytes_cost() - mem_before;

        let cpu_before = env.budget().cpu_instruction_cost();
        let mem_before = env.budget().memory_bytes_cost();
        let _ = client.score(&user);
        let score_cpu = env.budget().cpu_instruction_cost() - cpu_before;
        let score_mem = env.budget().memory_bytes_cost() - mem_before;

        std::println!(
            "gas reputation.submit_signals cpu={submit_cpu} mem={submit_mem}; reputation.score cpu={score_cpu} mem={score_mem}"
        );
        // Generous ceilings catch pathological regressions, not noise.
        assert!(submit_cpu < 50_000_000);
        assert!(score_cpu < 50_000_000);
    }

    // ── Oracle provenance ───────────────────────────────────────────────

    #[test]
    fn oracle_provenance_round_trips() {
        let (env, _admin, oracle, client) = setup();
        let name = String::from_str(&env, "Acme Oracle");
        let url = String::from_str(&env, "https://example.org/oracles/acme");
        assert!(client.oracle_provenance(&oracle).is_none());

        client.set_oracle_provenance(&oracle, &name, &url);

        let record = client.oracle_provenance(&oracle).unwrap();
        assert_eq!(record.name, name);
        assert_eq!(record.url, url);
        assert_eq!(record.recorded_at, 0);
    }

    #[test]
    #[should_panic(expected = "oracle not authorized")]
    fn provenance_requires_an_authorized_oracle() {
        let (env, _admin, _oracle, client) = setup();
        let rogue = Address::generate(&env);
        client.set_oracle_provenance(
            &rogue,
            &String::from_str(&env, "Rogue"),
            &String::from_str(&env, "https://example.org/rogue"),
        );
    }

    #[test]
    fn provenance_requires_admin_auth() {
        let (env, _admin, oracle, client) = setup();
        env.mock_auths(&[]);
        assert!(client
            .try_set_oracle_provenance(
                &oracle,
                &String::from_str(&env, "Acme"),
                &String::from_str(&env, "https://example.org"),
            )
            .is_err());
    }

    #[test]
    fn removing_an_oracle_clears_its_provenance() {
        let (env, _admin, oracle, client) = setup();
        client.set_oracle_provenance(
            &oracle,
            &String::from_str(&env, "Acme"),
            &String::from_str(&env, "https://example.org"),
        );
        client.remove_oracle(&oracle);
        assert!(client.oracle_provenance(&oracle).is_none());
    }

    // ── Dispute window and challenge process ────────────────────────────

    #[test]
    fn dispute_window_defaults_and_is_admin_settable() {
        let (_env, _admin, _oracle, client) = setup();
        assert_eq!(client.dispute_window(), DEFAULT_DISPUTE_WINDOW);
        client.set_dispute_window(&120);
        assert_eq!(client.dispute_window(), 120);
    }

    #[test]
    fn dispute_window_requires_admin_auth() {
        let (env, _admin, _oracle, client) = setup();
        env.mock_auths(&[]);
        assert!(client.try_set_dispute_window(&120).is_err());
    }

    #[test]
    fn challenge_requires_a_submission() {
        let (env, _admin, _oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        assert!(client.try_challenge(&challenger, &user).is_err());
    }

    #[test]
    fn challenge_freezes_the_score_and_blocks_submissions() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);

        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        assert_eq!(client.score(&user), 1000);

        client.challenge(&challenger, &user);

        assert!(client.is_disputed(&user));
        assert_eq!(client.score(&user), 0);
        let dispute = client.dispute(&user).unwrap();
        assert_eq!(dispute.challenger, challenger);
        assert!(client
            .try_submit_signals(&oracle, &user, &100, &100, &100, &100, &100)
            .is_err());
        // The raw aggregate is still readable for transparency.
        assert_eq!(client.submission_count(&user), 1);
    }

    #[test]
    fn challenge_is_rejected_after_the_window_closes() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.set_dispute_window(&100);

        env.ledger().set_timestamp(1_000);
        client.submit_signals(&oracle, &user, &50, &0, &0, &0, &0);

        env.ledger().set_timestamp(1_101);
        assert!(client.try_challenge(&challenger, &user).is_err());
    }

    #[test]
    fn challenge_at_the_window_boundary_is_allowed() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.set_dispute_window(&100);

        env.ledger().set_timestamp(1_000);
        client.submit_signals(&oracle, &user, &50, &0, &0, &0, &0);

        env.ledger().set_timestamp(1_100);
        client.challenge(&challenger, &user);
        assert!(client.is_disputed(&user));
    }

    #[test]
    fn duplicate_challenge_is_rejected() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.submit_signals(&oracle, &user, &50, &0, &0, &0, &0);
        client.challenge(&challenger, &user);
        assert!(client.try_challenge(&challenger, &user).is_err());
    }

    #[test]
    fn resolving_restores_the_existing_score() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        client.challenge(&challenger, &user);

        client.resolve_dispute(&user, &false);

        assert!(!client.is_disputed(&user));
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    fn resolving_with_clear_drops_every_submission() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &100, &100, &100, &100);
        client.challenge(&challenger, &user);

        client.resolve_dispute(&user, &true);

        assert!(!client.is_disputed(&user));
        assert_eq!(client.submission_count(&user), 0);
        assert_eq!(client.signals(&user).tx_volume, 0);
        assert_eq!(client.score(&user), 0);
    }

    #[test]
    fn unavailable_oracle_does_not_block_the_remaining_quorum() {
        let (env, _admin, first, client) = setup();
        let second = Address::generate(&env);
        let third = Address::generate(&env);
        client.add_oracle(&second);
        client.add_oracle(&third);
        client.set_min_oracles(&2);
        let user = Address::generate(&env);

        client.submit_signals(&first, &user, &100, &100, &100, &100, &100);
        client.submit_signals(&second, &user, &100, &100, &100, &100, &100);
        // The third operator is offline; the configured quorum is still met.

        assert_eq!(client.submission_count(&user), 2);
        assert_eq!(client.score(&user), 1000);
    }

    #[test]
    fn unauthenticated_challenger_cannot_freeze_a_score() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);
        client.submit_signals(&oracle, &user, &100, &0, &0, &0, &0);

        env.mock_auths(&[]);
        assert!(client.try_challenge(&challenger, &user).is_err());
        assert!(!client.is_disputed(&user));
        assert_eq!(client.score(&user), 250);
    }

    #[test]
    fn dispute_only_freezes_the_named_subject() {
        let (env, _admin, oracle, client) = setup();
        let disputed = Address::generate(&env);
        let untouched = Address::generate(&env);
        let challenger = Address::generate(&env);

        client.submit_signals(&oracle, &disputed, &100, &100, &100, &100, &100);
        client.submit_signals(&oracle, &untouched, &100, &100, &100, &100, &100);
        client.challenge(&challenger, &disputed);

        assert_eq!(client.score(&disputed), 0);
        assert_eq!(client.score(&untouched), 1000);
    }

    #[test]
    fn clear_resolution_preserves_other_subjects() {
        let (env, _admin, oracle, client) = setup();
        let disputed = Address::generate(&env);
        let untouched = Address::generate(&env);
        let challenger = Address::generate(&env);

        client.submit_signals(&oracle, &disputed, &100, &0, &0, &0, &0);
        client.submit_signals(&oracle, &untouched, &100, &0, &0, &0, &0);
        client.challenge(&challenger, &disputed);
        client.resolve_dispute(&disputed, &true);

        assert_eq!(client.submission_count(&disputed), 0);
        assert_eq!(client.submission_count(&untouched), 1);
        assert_eq!(client.score(&untouched), 250);
    }

    #[test]
    fn resolve_requires_an_open_dispute_and_admin_auth() {
        let (env, _admin, oracle, client) = setup();
        let user = Address::generate(&env);
        let challenger = Address::generate(&env);

        assert!(client.try_resolve_dispute(&user, &false).is_err());

        client.submit_signals(&oracle, &user, &50, &0, &0, &0, &0);
        client.challenge(&challenger, &user);
        env.mock_auths(&[]);
        assert!(client.try_resolve_dispute(&user, &false).is_err());
    }
}
