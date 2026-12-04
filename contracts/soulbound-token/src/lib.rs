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

// ── Storage keys ────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Token(Address), // address → TokenData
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
}
