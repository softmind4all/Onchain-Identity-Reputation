//! # Identity Aggregator Contract
//!
//! The top-level entry point that ties together soulbound tokens,
//! credentials, and reputation scores into a unified identity profile.
//!
//! ## Design
//! - Stores references (contract addresses) to the three sibling contracts
//! - Provides a single `profile` query that cross-calls all three
//! - Acts as the public-facing API for dApps and the SDK
//!
//! ## Contributor Guide
//! - `initialize`      → set sibling contract addresses (admin auth)
//! - `profile`         → aggregate view: token status + score + credential count
//! - `has_token`       → quick check: does this address hold a soulbound token?
//! - `update_contract` → admin rotates one sibling contract address
//! - `transfer_admin`  → rotate admin (e.g. to a timelock controller)
//!
//! ## Extension Points
//! - ZK proof verification hook for private credential disclosure
//! - Delegation: allow one address to act on behalf of another

#![no_std]
// The signal vector is part of the public contract ABI; keeping it flat is
// intentional rather than hiding it behind an extra struct.
#![allow(clippy::too_many_arguments)]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, symbol_short, Address, Bytes, Env, String,
};

// Minimal published interfaces for the sibling contracts. Declaring them locally
// avoids linking the sibling crates into the aggregator wasm.
#[contractclient(name = "SoulboundTokenClient")]
pub trait SoulboundTokenInterface {
    fn initialize(env: Env, admin: Address);
    fn mint(env: Env, recipient: Address, uri: String);
    fn revoke(env: Env, owner: Address);
    fn has(env: Env, owner: Address) -> bool;
    fn locked(env: Env) -> bool;
}

#[contractclient(name = "CredentialRegistryClient")]
pub trait CredentialRegistryInterface {
    fn initialize(env: Env, admin: Address);
    fn add_issuer(env: Env, issuer: Address);
    fn remove_issuer(env: Env, issuer: Address);
    fn is_issuer(env: Env, issuer: Address) -> bool;
    fn issue(
        env: Env,
        issuer: Address,
        subject: Address,
        credential_type: String,
        content_hash: Bytes,
        expires_at: u64,
    );
    fn revoke(env: Env, caller: Address, subject: Address, credential_type: String);
    fn verify(env: Env, subject: Address, credential_type: String) -> bool;
    fn credential_count(env: Env, subject: Address) -> u32;
}

#[contractclient(name = "ReputationScoreClient")]
pub trait ReputationScoreInterface {
    fn initialize(env: Env, admin: Address);
    fn add_oracle(env: Env, oracle: Address);
    fn remove_oracle(env: Env, oracle: Address);
    fn is_oracle(env: Env, oracle: Address) -> bool;
    fn submit_signals(
        env: Env,
        oracle: Address,
        subject: Address,
        tx_volume: u32,
        credential_count: u32,
        governance_votes: u32,
        account_age_days: u32,
        defi_interactions: u32,
        nonce: u64,
        evidence_hash: Bytes,
        evidence_uri: String,
    );
    fn score(env: Env, subject: Address) -> u32;
}

// ── TTL policy ───────────────────────────────────────────────────────────────
const TTL_THRESHOLD: u32 = 100;
const TTL_EXTEND_TO: u32 = 100_000;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    SoulboundContract,
    CredentialContract,
    ReputationContract,
}

// ── Data types ────────────────────────────────────────────────────────────────

/// Aggregated identity profile returned to callers.
#[contracttype]
#[derive(Clone)]
pub struct IdentityProfile {
    pub subject: Address,
    /// True if the subject holds a valid soulbound token
    pub has_soulbound: bool,
    /// Reputation score [0, 1000]
    pub reputation_score: u32,
    /// Number of active credentials
    pub credential_count: u32,
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct IdentityAggregator;

#[contractimpl]
impl IdentityAggregator {
    /// Initialize with addresses of the three sibling contracts.
    ///
    /// The admin must authorize initialization; deploy and initialize atomically.
    pub fn initialize(
        env: Env,
        admin: Address,
        soulbound_contract: Address,
        credential_contract: Address,
        reputation_contract: Address,
    ) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::SoulboundContract, &soulbound_contract);
        env.storage()
            .instance()
            .set(&DataKey::CredentialContract, &credential_contract);
        env.storage()
            .instance()
            .set(&DataKey::ReputationContract, &reputation_contract);
        bump_instance(&env);
    }

    /// Returns the configured admin address.
    pub fn admin(env: Env) -> Address {
        read_admin(&env)
    }

    /// Rotate the admin address. The current admin must authorize.
    ///
    /// Lets a deployed contract move to a timelock controller (a contract
    /// address) without a redeploy.
    pub fn transfer_admin(env: Env, new_admin: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setadmin"),), (new_admin,));
    }

    /// Returns the aggregated identity profile for `subject`.
    ///
    /// Cross-calls the soulbound token, credential registry and reputation
    /// score contracts configured at initialization.
    pub fn profile(env: Env, subject: Address) -> IdentityProfile {
        let soulbound = read_address(&env, DataKey::SoulboundContract);
        let credentials = read_address(&env, DataKey::CredentialContract);
        let reputation = read_address(&env, DataKey::ReputationContract);

        let has_soulbound = SoulboundTokenClient::new(&env, &soulbound).has(&subject);
        let credential_count =
            CredentialRegistryClient::new(&env, &credentials).credential_count(&subject);
        let reputation_score = ReputationScoreClient::new(&env, &reputation).score(&subject);

        bump_instance(&env);
        IdentityProfile {
            subject,
            has_soulbound,
            reputation_score,
            credential_count,
        }
    }

    /// Quick soulbound token existence check.
    pub fn has_token(env: Env, subject: Address) -> bool {
        let soulbound = read_address(&env, DataKey::SoulboundContract);
        let result = SoulboundTokenClient::new(&env, &soulbound).has(&subject);
        bump_instance(&env);
        result
    }

    /// Update a sibling contract address (admin only, for upgrades).
    pub fn update_contract(env: Env, key: DataKey, new_address: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        // Only allow updating the three contract keys, not Admin itself.
        match key {
            DataKey::SoulboundContract
            | DataKey::CredentialContract
            | DataKey::ReputationContract => {
                env.storage().instance().set(&key, &new_address);
                bump_instance(&env);
                env.events()
                    .publish((symbol_short!("setcfg"),), (new_address,));
            }
            _ => panic!("invalid key"),
        }
    }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

fn read_admin(env: &Env) -> Address {
    match env.storage().instance().get(&DataKey::Admin) {
        Some(admin) => admin,
        None => panic!("not initialized"),
    }
}

fn read_address(env: &Env, key: DataKey) -> Address {
    match env.storage().instance().get(&key) {
        Some(address) => address,
        None => panic!("contract not configured"),
    }
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    extern crate std;

    use super::*;
    use credential_registry::CredentialRegistry;
    use reputation_score::ReputationScore;
    use soroban_sdk::testutils::{Address as _, Events as _};
    use soroban_sdk::{Bytes, Env, String};
    use soulbound_token::SoulboundToken;

    struct World {
        env: Env,
        aggregator: IdentityAggregatorClient<'static>,
        soulbound: SoulboundTokenClient<'static>,
        credentials: CredentialRegistryClient<'static>,
        reputation: ReputationScoreClient<'static>,
        admin: Address,
        issuer: Address,
        oracle: Address,
    }

    fn setup() -> World {
        let env = Env::default();
        env.mock_all_auths();

        let sb_id = env.register_contract(None, SoulboundToken);
        let cr_id = env.register_contract(None, CredentialRegistry);
        let rs_id = env.register_contract(None, ReputationScore);
        let agg_id = env.register_contract(None, IdentityAggregator);

        let soulbound = SoulboundTokenClient::new(&env, &sb_id);
        let credentials = CredentialRegistryClient::new(&env, &cr_id);
        let reputation = ReputationScoreClient::new(&env, &rs_id);
        let aggregator = IdentityAggregatorClient::new(&env, &agg_id);

        let admin = Address::generate(&env);
        let issuer = Address::generate(&env);
        let oracle = Address::generate(&env);

        soulbound.initialize(&admin);
        credentials.initialize(&admin);
        reputation.initialize(&admin);
        credentials.add_issuer(&issuer);
        reputation.add_oracle(&oracle);
        aggregator.initialize(&admin, &sb_id, &cr_id, &rs_id);

        World {
            env,
            aggregator,
            soulbound,
            credentials,
            reputation,
            admin,
            issuer,
            oracle,
        }
    }

    #[test]
    fn empty_profile_is_zeroed() {
        let world = setup();
        let user = Address::generate(&world.env);
        let profile = world.aggregator.profile(&user);
        assert_eq!(profile.subject, user);
        assert!(!profile.has_soulbound);
        assert_eq!(profile.reputation_score, 0);
        assert_eq!(profile.credential_count, 0);
    }

    #[test]
    fn full_identity_to_reputation_workflow() {
        let world = setup();
        let user = Address::generate(&world.env);

        // 1. Identity registration: mint soulbound token
        world
            .soulbound
            .mint(&user, &String::from_str(&world.env, "ipfs://QmIdentity"));
        assert!(world.aggregator.has_token(&user));

        // 2. Credential issuance and verification
        let ctype = String::from_str(&world.env, "KYC");
        world.credentials.issue(
            &world.issuer,
            &user,
            &ctype,
            &Bytes::from_slice(&world.env, &[7u8; 32]),
            &0u64,
        );
        assert!(world.credentials.verify(&user, &ctype));

        // 3. Reputation submission (credentials = 100 → 300/1000)
        world.reputation.submit_signals(
            &world.oracle,
            &user,
            &100,
            &100,
            &0,
            &50,
            &25,
            &1u64,
            &Bytes::from_slice(&world.env, &[1u8; 32]),
            &String::from_str(&world.env, "urn:sha256:agg1"),
        );

        // 4. Aggregated profile reflects all three contracts
        let profile = world.aggregator.profile(&user);
        assert!(profile.has_soulbound);
        assert_eq!(profile.credential_count, 1);
        assert_eq!(profile.reputation_score, world.reputation.score(&user));
        assert_eq!(profile.reputation_score, 300 + 250 + 75 + 37);
    }

    #[test]
    fn revocations_are_reflected_in_profile() {
        let world = setup();
        let user = Address::generate(&world.env);
        let ctype = String::from_str(&world.env, "KYC");

        world
            .soulbound
            .mint(&user, &String::from_str(&world.env, "ipfs://QmIdentity"));
        world.credentials.issue(
            &world.issuer,
            &user,
            &ctype,
            &Bytes::from_slice(&world.env, &[7u8; 32]),
            &0u64,
        );

        world.credentials.revoke(&world.issuer, &user, &ctype);
        world.soulbound.revoke(&user);

        let profile = world.aggregator.profile(&user);
        assert!(!profile.has_soulbound);
        assert_eq!(profile.credential_count, 0);
    }

    /// Conformance: revocation is immediate for credential state, but the
    /// reputation score is oracle-supplied and only changes on the next
    /// submission. This test pins both halves of that contract so a consumer
    /// can rely on the documented staleness window instead of assuming the
    /// score updates atomically with revocation.
    #[test]
    fn revocation_updates_state_immediately_and_score_on_next_submission() {
        let world = setup();
        let user = Address::generate(&world.env);
        let ctype = String::from_str(&world.env, "KYC");

        world
            .soulbound
            .mint(&user, &String::from_str(&world.env, "ipfs://QmIdentity"));
        world.credentials.issue(
            &world.issuer,
            &user,
            &ctype,
            &Bytes::from_slice(&world.env, &[9u8; 32]),
            &0u64,
        );
        // Only the credential signal: 100 * 300 / 100 = 300.
        world.reputation.submit_signals(
            &world.oracle,
            &user,
            &0,
            &100,
            &0,
            &0,
            &0,
            &1u64,
            &Bytes::from_slice(&world.env, &[2u8; 32]),
            &String::from_str(&world.env, "urn:sha256:agg2"),
        );
        assert_eq!(world.aggregator.profile(&user).reputation_score, 300);

        world.credentials.revoke(&world.issuer, &user, &ctype);
        world.soulbound.revoke(&user);

        let after_revoke = world.aggregator.profile(&user);
        assert!(!after_revoke.has_soulbound);
        assert_eq!(after_revoke.credential_count, 0);
        // Oracle-fed score intentionally lags revocation until the next push.
        assert_eq!(after_revoke.reputation_score, 300);

        // The next oracle submission clears the credential signal.
        world.reputation.submit_signals(
            &world.oracle,
            &user,
            &0,
            &0,
            &0,
            &0,
            &0,
            &2u64,
            &Bytes::from_slice(&world.env, &[3u8; 32]),
            &String::from_str(&world.env, "urn:sha256:agg3"),
        );
        assert_eq!(world.aggregator.profile(&user).reputation_score, 0);
    }

    #[test]
    #[should_panic(expected = "already initialized")]
    fn double_init_fails() {
        let world = setup();
        world.aggregator.initialize(
            &world.admin,
            &Address::generate(&world.env),
            &Address::generate(&world.env),
            &Address::generate(&world.env),
        );
    }

    #[test]
    fn admin_can_rotate_a_contract() {
        let world = setup();
        // Rotate to a freshly deployed, initialized sibling contract.
        let new_sb_id = world.env.register_contract(None, SoulboundToken);
        let new_sb = SoulboundTokenClient::new(&world.env, &new_sb_id);
        new_sb.initialize(&world.admin);
        world
            .aggregator
            .update_contract(&DataKey::SoulboundContract, &new_sb_id);
        let user = Address::generate(&world.env);
        // The rotated contract holds no token for this user.
        assert!(!world.aggregator.has_token(&user));
    }

    #[test]
    fn admin_transfer_rotates_control() {
        let world = setup();
        let new_admin = Address::generate(&world.env);
        world.aggregator.transfer_admin(&new_admin);
        assert_eq!(world.aggregator.admin(), new_admin);
        // The new admin can still rotate sibling contracts.
        world
            .aggregator
            .update_contract(&DataKey::CredentialContract, &Address::generate(&world.env));
    }

    #[test]
    fn admin_changes_emit_events() {
        let world = setup();
        let before = world.env.events().all().len();

        world
            .aggregator
            .transfer_admin(&Address::generate(&world.env));
        let after_admin = world.env.events().all().len();
        assert!(after_admin > before, "transfer_admin must publish an event");

        world
            .aggregator
            .update_contract(&DataKey::CredentialContract, &Address::generate(&world.env));
        assert!(
            world.env.events().all().len() > after_admin,
            "update_contract must publish an event"
        );
    }

    #[test]
    fn unauthorized_update_is_rejected() {
        let world = setup();
        world.env.mock_auths(&[]);
        assert!(world
            .aggregator
            .try_update_contract(&DataKey::CredentialContract, &Address::generate(&world.env))
            .is_err());
    }

    /// Gas baseline for the cross-contract profile read. Run with:
    ///   cargo test -p identity-aggregator benchmark_gas -- --ignored --nocapture
    #[test]
    #[ignore = "gas benchmark"]
    fn benchmark_gas_profile() {
        let world = setup();
        world.env.budget().reset_unlimited();
        let user = Address::generate(&world.env);
        let ctype = String::from_str(&world.env, "KYC");
        world
            .soulbound
            .mint(&user, &String::from_str(&world.env, "ipfs://QmIdentity"));
        world.credentials.issue(
            &world.issuer,
            &user,
            &ctype,
            &Bytes::from_slice(&world.env, &[5u8; 32]),
            &0u64,
        );
        world.reputation.submit_signals(
            &world.oracle,
            &user,
            &50,
            &100,
            &20,
            &365,
            &10,
            &1u64,
            &Bytes::from_slice(&world.env, &[4u8; 32]),
            &String::from_str(&world.env, "urn:sha256:agg4"),
        );

        let cpu_before = world.env.budget().cpu_instruction_cost();
        let mem_before = world.env.budget().memory_bytes_cost();
        let profile = world.aggregator.profile(&user);
        let cpu = world.env.budget().cpu_instruction_cost() - cpu_before;
        let mem = world.env.budget().memory_bytes_cost() - mem_before;

        std::println!(
            "gas aggregator.profile cpu={cpu} mem={mem} score={}",
            profile.reputation_score
        );
        assert!(cpu < 100_000_000);
    }
}
