//! # Soulbound Token Contract
//!
//! A non-transferable identity token bound to a single Stellar address.
//! Inspired by ERC-5192 (Ethereum) but adapted for Soroban.
//!
//! ## Design
//! - One token per address (enforced on mint)
//! - Transfer is permanently disabled — the token is "soul-bound"
//! - Admin can mint and revoke tokens (e.g. for fraud/abuse)
//! - Admin can be rotated via `transfer_admin`
//! - Metadata URI points to off-chain DID document (IPFS / Stellar TOML)

#![no_std]

use shared::{
    Error, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, String,
};

const MAX_URI_LEN: u32 = 256;

// ── Storage keys ────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Token(Address), // address -> TokenData
}

// ── Data types ───────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenData {
    /// W3C DID or IPFS URI pointing to the identity document
    pub uri: String,
    /// Unix timestamp of issuance
    pub issued_at: u64,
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

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct SoulboundToken;

#[contractimpl]
impl SoulboundToken {
    /// Initialize the contract with an admin address.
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

    /// Transfer admin authority to a new address.
    pub fn transfer_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let old_admin = require_admin(&env)?;
        new_admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        env.events()
            .publish((symbol_short!("adm_xfer"),), (old_admin, new_admin));
        Ok(())
    }

    /// Returns the current admin address.
    pub fn admin(env: Env) -> Result<Address, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotFound)
    }

    /// Mint a soulbound token to `recipient`.
    /// Each address may hold at most one token.
    pub fn mint(env: Env, recipient: Address, uri: String) -> Result<(), Error> {
        require_admin(&env)?;

        if uri.is_empty() || uri.len() > MAX_URI_LEN {
            return Err(Error::InvalidInput);
        }

        let key = DataKey::Token(recipient.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let data = TokenData {
            uri,
            issued_at: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&key, &data);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        env.events().publish((symbol_short!("mint"),), (recipient,));
        Ok(())
    }

    /// Revoke (burn) a token. Admin only.
    pub fn revoke(env: Env, owner: Address) -> Result<(), Error> {
        require_admin(&env)?;

        let key = DataKey::Token(owner.clone());
        if !env.storage().persistent().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage().persistent().remove(&key);
        env.events().publish((symbol_short!("revoke"),), (owner,));
        Ok(())
    }

    /// Returns true if `owner` currently holds a soulbound token.
    pub fn has_token(env: Env, owner: Address) -> bool {
        extend_instance(&env);
        let key = DataKey::Token(owner);
        if env.storage().persistent().has(&key) {
            env.storage().persistent().extend_ttl(
                &key,
                PERSISTENT_TTL_THRESHOLD,
                PERSISTENT_TTL_BUMP,
            );
            true
        } else {
            false
        }
    }

    /// Returns token metadata for `owner`, or `Error::NotFound` if none exists.
    pub fn get(env: Env, owner: Address) -> Result<TokenData, Error> {
        extend_instance(&env);
        let key = DataKey::Token(owner);
        let data: TokenData = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(data)
    }

    /// Returns true — soulbound tokens are always locked (non-transferable).
    pub fn locked(_env: Env) -> bool {
        true
    }

    /// Explicitly extend the persistent TTL of a token entry (keeper maintenance).
    pub fn extend_token_ttl(env: Env, owner: Address) -> Result<(), Error> {
        extend_instance(&env);
        let key = DataKey::Token(owner);
        if !env.storage().persistent().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(())
    }

    /// Upgrade contract WASM. Admin only.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_admin(&env)?;
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }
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
        let contract_id = env.register(SoulboundToken, ());
        let client = SoulboundTokenClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        client.initialize(&admin);
        (env, admin, client)
    }

    #[test]
    fn mint_and_get() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let uri = String::from_str(&env, "ipfs://QmTest123");
        assert!(!client.has_token(&user));
        client.mint(&user, &uri);
        assert!(client.has_token(&user));
        let token = client.get(&user);
        assert_eq!(token.uri, uri);
    }

    #[test]
    fn double_mint_fails() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let uri = String::from_str(&env, "ipfs://QmTest123");
        client.mint(&user, &uri);
        let res = client.try_mint(&user, &uri);
        assert_eq!(res, Err(Ok(Error::AlreadyExists)));
    }

    #[test]
    fn revoke_removes_token() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        client.mint(&user, &String::from_str(&env, "ipfs://QmTest123"));
        assert!(client.has_token(&user));
        client.revoke(&user);
        assert!(!client.has_token(&user));
        assert_eq!(client.try_get(&user), Err(Ok(Error::NotFound)));
    }

    #[test]
    fn empty_uri_rejected() {
        let (env, _admin, client) = setup();
        let user = Address::generate(&env);
        let res = client.try_mint(&user, &String::from_str(&env, ""));
        assert_eq!(res, Err(Ok(Error::InvalidInput)));
    }

    #[test]
    fn unauthorized_mint_rejected() {
        let env = Env::default();
        let contract_id = env.register(SoulboundToken, ());
        let client = SoulboundTokenClient::new(&env, &contract_id);
        let admin = Address::generate(&env);
        let user = Address::generate(&env);

        env.mock_all_auths();
        client.initialize(&admin);

        // Disable mocked auths to verify admin.require_auth() is enforced
        env.set_auths(&[]);
        let res = client.try_mint(&user, &String::from_str(&env, "ipfs://QmTest123"));
        assert!(res.is_err());
    }

    #[test]
    fn transfer_admin_works() {
        let (env, _admin, client) = setup();
        let new_admin = Address::generate(&env);
        client.transfer_admin(&new_admin);
        assert_eq!(client.admin(), new_admin);
    }

    #[test]
    fn locked_is_always_true() {
        let (_env, _admin, client) = setup();
        assert!(client.locked());
    }
}
