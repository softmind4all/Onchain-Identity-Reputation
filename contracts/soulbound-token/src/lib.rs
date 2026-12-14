//! # Soulbound Token Contract
//!
//! A non-transferable identity token bound to a single Stellar address.
//! Inspired by ERC-5192 (Ethereum) but adapted for Soroban.
//!
//! ## Design
//! - One token per address (enforced on mint)
//! - Transfer is permanently disabled — the token is "soul-bound"
//! - Admin can revoke tokens (e.g. for fraud/abuse)
//! - Metadata URI points to off-chain DID document (IPFS / Stellar TOML)
//!
//! ## Contributor Guide
//! - `mint`   → issue a new identity token to an address
//! - `revoke` → admin-only burn
//! - `get`    → read token metadata for an address
//! - `has`    → non-panicking existence check used by the aggregator
//! - `locked` → always returns true (ERC-5192 compatibility signal)
//! - `transfer_admin` → rotate admin (e.g. to a timelock controller)
//! - `begin_recovery` / `cancel_recovery` / `complete_recovery` → move an
//!   identity to a new address after a public delay

#![no_std]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env, String};

// ── TTL policy ───────────────────────────────────────────────────────────────
// Persistent entries are bumped on every read/write so a live token cannot be
// silently archived and "disappear" from the identity profile.
const TTL_THRESHOLD: u32 = 100;
const TTL_EXTEND_TO: u32 = 100_000;

/// Default recovery delay. A short delay would let a compromised admin move a
/// token before the owner can react; one week gives the owner time to cancel.
const DEFAULT_RECOVERY_DELAY: u64 = 7 * 24 * 60 * 60;
const MIN_RECOVERY_DELAY: u64 = 60 * 60;
/// Upper bound prevents an admin from configuring a delay that is effectively
/// permanent while still allowing long custody windows.
const MAX_RECOVERY_DELAY: u64 = 365 * 24 * 60 * 60;
/// Bounded metadata URI to avoid arbitrary on-chain storage.
pub const MAX_URI_LEN: u32 = 512;

// ── Storage keys ────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Token(Address),    // address → TokenData
    Recovery(Address), // old owner → RecoveryRequest
    RecoveryDelay,     // seconds between begin and complete
}

// ── Data types ───────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone)]
pub struct TokenData {
    /// W3C DID or IPFS URI pointing to the identity document
    pub uri: String,
    /// Unix timestamp of issuance
    pub issued_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct RecoveryRequest {
    /// Address that will receive the token
    pub new_owner: Address,
    /// Unix timestamp when the request was made
    pub requested_at: u64,
    /// Unix timestamp after which `complete_recovery` may run
    pub executable_at: u64,
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct SoulboundToken;

#[contractimpl]
impl SoulboundToken {
    /// Initialize the contract with an admin address.
    ///
    /// The admin must authorize initialization. Deploy and initialize in the
    /// same transaction to prevent an attacker from front-running the setup.
    pub fn initialize(env: Env, admin: Address) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::RecoveryDelay, &DEFAULT_RECOVERY_DELAY);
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

    /// Mint a soulbound token to `recipient`. Each address may hold at most one.
    pub fn mint(env: Env, recipient: Address, uri: String) {
        let admin = read_admin(&env);
        admin.require_auth();

        if uri.is_empty() {
            panic!("uri cannot be empty");
        }
        if uri.len() > MAX_URI_LEN {
            panic!("uri too long");
        }

        let key = DataKey::Token(recipient.clone());
        if env.storage().persistent().has(&key) {
            panic!("token already exists for this address");
        }

        let data = TokenData {
            uri,
            issued_at: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&key, &data);
        bump_persistent(&env, &key);
        env.events().publish((symbol_short!("mint"),), (recipient,));
    }

    /// Revoke (burn) a token. Admin only.
    pub fn revoke(env: Env, owner: Address) {
        let admin = read_admin(&env);
        admin.require_auth();

        let key = DataKey::Token(owner.clone());
        if !env.storage().persistent().has(&key) {
            panic!("token not found");
        }
        env.storage().persistent().remove(&key);
        bump_instance(&env);
        env.events().publish((symbol_short!("revoke"),), (owner,));
    }

    /// Returns token metadata for `owner`, or panics if none exists.
    pub fn get(env: Env, owner: Address) -> TokenData {
        let key = DataKey::Token(owner);
        if !env.storage().persistent().has(&key) {
            panic!("token not found");
        }
        bump_persistent(&env, &key);
        env.storage().persistent().get(&key).unwrap()
    }

    /// Non-panicking existence check used by identity-aggregator.
    pub fn has(env: Env, owner: Address) -> bool {
        let key = DataKey::Token(owner);
        if env.storage().persistent().has(&key) {
            bump_persistent(&env, &key);
            true
        } else {
            false
        }
    }

    /// Returns true — soulbound tokens are always locked (non-transferable).
    pub fn locked(_env: Env) -> bool {
        true
    }

    /// Explicitly rejects transfers. Present so wallets get a deterministic
    /// error instead of a missing-method failure.
    pub fn transfer(_env: Env, _from: Address, _to: Address) {
        panic!("soulbound token is non-transferable");
    }

    /// Set the delay between `begin_recovery` and `complete_recovery`. Admin
    /// only, and never shorter than one hour.
    pub fn set_recovery_delay(env: Env, seconds: u64) {
        let admin = read_admin(&env);
        admin.require_auth();
        if seconds < MIN_RECOVERY_DELAY {
            panic!("recovery delay too short");
        }
        if seconds > MAX_RECOVERY_DELAY {
            panic!("recovery delay too long");
        }
        env.storage()
            .instance()
            .set(&DataKey::RecoveryDelay, &seconds);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("recdelay"),), (seconds,));
    }

    /// Current recovery delay in seconds.
    pub fn recovery_delay(env: Env) -> u64 {
        read_recovery_delay(&env)
    }

    /// Start moving `old_owner`'s token to `new_owner`.
    ///
    /// The admin starts it, and the new owner must authorize, which proves
    /// control of the destination. The request becomes public and executable
    /// only after the recovery delay. The old owner can cancel it during that
    /// window if they still hold their key.
    pub fn begin_recovery(env: Env, old_owner: Address, new_owner: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        new_owner.require_auth();

        let old_key = DataKey::Token(old_owner.clone());
        if !env.storage().persistent().has(&old_key) {
            panic!("token not found");
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Token(new_owner.clone()))
        {
            panic!("new owner already has a token");
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Recovery(old_owner.clone()))
        {
            panic!("recovery already requested");
        }

        let now = env.ledger().timestamp();
        let executable_at = now
            .checked_add(read_recovery_delay(&env))
            .expect("recovery delay overflow");
        let request = RecoveryRequest {
            new_owner: new_owner.clone(),
            requested_at: now,
            executable_at,
        };
        let key = DataKey::Recovery(old_owner.clone());
        env.storage().persistent().set(&key, &request);
        bump_persistent(&env, &key);
        env.events()
            .publish((symbol_short!("recovery"),), (old_owner, new_owner));
    }

    /// Cancel a pending recovery. The old owner or the admin may cancel.
    pub fn cancel_recovery(env: Env, caller: Address, old_owner: Address) {
        caller.require_auth();
        if caller != read_admin(&env) && caller != old_owner {
            panic!("unauthorized");
        }
        let key = DataKey::Recovery(old_owner.clone());
        if !env.storage().persistent().has(&key) {
            panic!("no recovery requested");
        }
        env.storage().persistent().remove(&key);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("reccancel"),), (old_owner,));
    }

    /// Complete a recovery after the delay has elapsed. Admin only.
    ///
    /// The token data keeps its original URI and issue time, so the identity
    /// history moves with the token instead of starting again.
    pub fn complete_recovery(env: Env, old_owner: Address) {
        let admin = read_admin(&env);
        admin.require_auth();

        let request: RecoveryRequest = match env
            .storage()
            .persistent()
            .get(&DataKey::Recovery(old_owner.clone()))
        {
            Some(request) => request,
            None => panic!("no recovery requested"),
        };
        if env.ledger().timestamp() < request.executable_at {
            panic!("recovery delay not elapsed");
        }

        let old_key = DataKey::Token(old_owner.clone());
        let data: TokenData = match env.storage().persistent().get(&old_key) {
            Some(data) => data,
            None => panic!("token not found"),
        };
        let new_key = DataKey::Token(request.new_owner.clone());
        if env.storage().persistent().has(&new_key) {
            panic!("new owner already has a token");
        }

        env.storage().persistent().remove(&old_key);
        env.storage().persistent().set(&new_key, &data);
        bump_persistent(&env, &new_key);
        env.storage()
            .persistent()
            .remove(&DataKey::Recovery(old_owner.clone()));
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("recdone"),), (old_owner, request.new_owner));
    }

    /// Pending recovery request for `old_owner`, if any.
    pub fn recovery(env: Env, old_owner: Address) -> Option<RecoveryRequest> {
        let key = DataKey::Recovery(old_owner);
        match env.storage().persistent().get(&key) {
            Some(request) => {
                bump_persistent(&env, &key);
                Some(request)
            }
            None => None,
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

fn read_recovery_delay(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::RecoveryDelay)
        .unwrap_or(DEFAULT_RECOVERY_DELAY)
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
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::Env;

    fn setup() -> (Env, Address, SoulboundTokenClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register_contract(None, SoulboundToken);
        let client = SoulboundTokenClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        client.initialize(&admin);
        (env, admin, client)
    }

    #[test]
    fn mint_and_get() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let uri = String::from_str(&env, "ipfs://Qm...");
        client.mint(&user, &uri);
        let token = client.get(&user);
        assert_eq!(token.uri, uri);
        assert!(client.has(&user));
    }

    #[test]
    #[should_panic(expected = "token already exists")]
    fn double_mint_fails() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let uri = String::from_str(&env, "ipfs://Qm...");
        client.mint(&user, &uri);
        client.mint(&user, &uri);
    }

    #[test]
    fn revoke_removes_token() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, "ipfs://Qm..."));
        client.revoke(&user);
        assert!(!client.has(&user));
    }

    #[test]
    #[should_panic(expected = "token not found")]
    fn get_after_revoke_panics() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, "ipfs://Qm..."));
        client.revoke(&user);
        client.get(&user);
    }

    #[test]
    #[should_panic(expected = "already initialized")]
    fn double_init_fails() {
        let (env, _admin, client) = setup();
        client.initialize(&Address::generate(&env));
    }

    #[test]
    fn admin_transfer_rotates_control() {
        let (env, _admin, client) = setup();
        let new_admin = Address::generate(&env);
        client.transfer_admin(&new_admin);
        assert_eq!(client.admin(), new_admin);
        // The new admin can mint.
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, "ipfs://Qm..."));
        assert!(client.has(&user));
    }

    #[test]
    fn unauthorized_mint_is_rejected() {
        let (env, _admin, client) = setup();
        env.mock_auths(&[]);
        let user = Address::generate(&env);
        let uri = String::from_str(&env, "ipfs://Qm...");
        assert!(client.try_mint(&user, &uri).is_err());
    }

    #[test]
    fn unauthorized_revoke_is_rejected() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, "ipfs://Qm..."));
        env.mock_auths(&[]);
        assert!(client.try_revoke(&user).is_err());
    }

    #[test]
    #[should_panic(expected = "uri cannot be empty")]
    fn empty_uri_is_rejected() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, ""));
    }

    #[test]
    #[should_panic(expected = "non-transferable")]
    fn transfer_is_rejected() {
        let (env, _admin, client) = setup();
        let from = Address::generate(&env);
        let to = Address::generate(&env);
        client.transfer(&from, &to);
    }

    #[test]
    fn locked_is_always_true() {
        let (_env, _admin, client) = setup();
        assert!(client.locked());
    }

    #[test]
    fn recovery_moves_the_token_after_the_delay() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        client.begin_recovery(&old, &new);
        let request = client.recovery(&old).unwrap();
        assert_eq!(request.new_owner, new);
        assert_eq!(
            request.executable_at,
            request.requested_at + client.recovery_delay()
        );

        env.ledger().set_timestamp(request.executable_at);
        client.complete_recovery(&old);
        assert!(!client.has(&old));
        assert!(client.has(&new));
        assert_eq!(client.get(&new).uri, String::from_str(&env, "ipfs://Qm"));
        assert!(client.recovery(&old).is_none());
    }

    #[test]
    #[should_panic(expected = "delay not elapsed")]
    fn complete_before_the_delay_fails() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        client.begin_recovery(&old, &new);
        client.complete_recovery(&old);
    }

    #[test]
    fn old_owner_can_cancel_recovery() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        client.begin_recovery(&old, &new);
        client.cancel_recovery(&old, &old);
        assert!(client.recovery(&old).is_none());
        assert!(client.has(&old));
    }

    #[test]
    #[should_panic(expected = "recovery already requested")]
    fn double_begin_fails() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        client.begin_recovery(&old, &new);
        client.begin_recovery(&old, &new);
    }

    #[test]
    #[should_panic(expected = "new owner already has a token")]
    fn recovery_to_existing_holder_fails() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        client.mint(&new, &String::from_str(&env, "ipfs://Qm2"));
        client.begin_recovery(&old, &new);
    }

    #[test]
    #[should_panic(expected = "recovery delay too short")]
    fn short_recovery_delay_is_rejected() {
        let (_env, _admin, client) = setup();
        client.set_recovery_delay(&60u64);
    }

    #[test]
    fn unauthorized_begin_recovery_is_rejected() {
        let (env, _admin, client) = setup();
        let old = Address::generate(&env);
        let new = Address::generate(&env);
        client.mint(&old, &String::from_str(&env, "ipfs://Qm"));
        env.mock_auths(&[]);
        assert!(client.try_begin_recovery(&old, &new).is_err());
    }

    #[test]
    #[should_panic(expected = "recovery delay too long")]
    fn overly_long_recovery_delay_is_rejected() {
        let (_env, _admin, client) = setup();
        client.set_recovery_delay(&(MAX_RECOVERY_DELAY + 1));
    }

    #[test]
    fn recovery_delay_bounds_are_configurable() {
        let (_env, _admin, client) = setup();
        client.set_recovery_delay(&MIN_RECOVERY_DELAY);
        assert_eq!(client.recovery_delay(), MIN_RECOVERY_DELAY);
        client.set_recovery_delay(&MAX_RECOVERY_DELAY);
        assert_eq!(client.recovery_delay(), MAX_RECOVERY_DELAY);
    }

    #[test]
    fn mint_rejects_an_overlong_uri() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let uri = "u".repeat((MAX_URI_LEN + 1) as usize);
        assert!(client
            .try_mint(&user, &String::from_str(&env, &uri))
            .is_err());
    }
}
