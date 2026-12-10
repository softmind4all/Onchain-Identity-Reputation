//! # Identity Aggregator Contract
//!
//! The top-level entry point that ties together soulbound tokens,
//! credentials, and reputation scores into a unified identity profile
//! via live Soroban cross-contract invocations.

#![no_std]

use shared::{Error, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, vec, Address, BytesN, Env, IntoVal, Symbol,
};

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    SoulboundContract,
    CredentialContract,
    ReputationContract,
}

// ── Data types ────────────────────────────────────────────────────────────────

/// Aggregated identity profile returned to callers.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IdentityProfile {
    pub subject: Address,
    /// True if the subject holds a valid soulbound token
    pub has_soulbound: bool,
    /// Reputation score [0, 1000]
    pub reputation_score: u32,
    /// Number of active credentials
    pub credential_count: u32,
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

fn get_contract(env: &Env, key: DataKey) -> Result<Address, Error> {
    env.storage().instance().get(&key).ok_or(Error::NotFound)
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct IdentityAggregator;

#[contractimpl]
impl IdentityAggregator {
    /// Initialize with addresses of the three sibling contracts.
    pub fn initialize(
        env: Env,
        admin: Address,
        soulbound_contract: Address,
        credential_contract: Address,
        reputation_contract: Address,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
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

    /// Upgrade contract WASM. Admin only.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_admin(&env)?;
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    /// Returns the aggregated identity profile for `subject` by cross-calling
    /// `soulbound-token`, `credential-registry`, and `reputation-score`.
    pub fn profile(env: Env, subject: Address) -> Result<IdentityProfile, Error> {
        extend_instance(&env);

        let sb_addr = get_contract(&env, DataKey::SoulboundContract)?;
        let cr_addr = get_contract(&env, DataKey::CredentialContract)?;
        let rs_addr = get_contract(&env, DataKey::ReputationContract)?;

        let has_soulbound: bool = env.invoke_contract(
            &sb_addr,
            &Symbol::new(&env, "has_token"),
            vec![&env, subject.clone().into_val(&env)],
        );

        let credential_count: u32 = env.invoke_contract(
            &cr_addr,
            &Symbol::new(&env, "active_count"),
            vec![&env, subject.clone().into_val(&env)],
        );

        let reputation_score: u32 = env.invoke_contract(
            &rs_addr,
            &Symbol::new(&env, "score"),
            vec![&env, subject.clone().into_val(&env)],
        );

        Ok(IdentityProfile {
            subject,
            has_soulbound,
            reputation_score,
            credential_count,
        })
    }

    /// Quick soulbound token existence check via cross-contract call.
    pub fn has_token(env: Env, subject: Address) -> Result<bool, Error> {
        extend_instance(&env);
        let sb_addr = get_contract(&env, DataKey::SoulboundContract)?;
        let exists: bool = env.invoke_contract(
            &sb_addr,
            &Symbol::new(&env, "has_token"),
            vec![&env, subject.into_val(&env)],
        );
        Ok(exists)
    }

    /// Update a sibling contract address (admin only, for upgrades).
    pub fn update_contract(env: Env, key: DataKey, new_address: Address) -> Result<(), Error> {
        require_admin(&env)?;
        match key {
            DataKey::SoulboundContract
            | DataKey::CredentialContract
            | DataKey::ReputationContract => {
                env.storage().instance().set(&key, &new_address);
                env.events()
                    .publish((symbol_short!("upd_ctr"),), (key, new_address));
                Ok(())
            }
            DataKey::Admin => Err(Error::InvalidInput),
        }
    }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{Bytes, Env, String};

    mod sb_wasm {
        soroban_sdk::contractimport!(
            file = "../../target/wasm32v1-none/release/soulbound_token.wasm"
        );
    }
    mod cr_wasm {
        soroban_sdk::contractimport!(
            file = "../../target/wasm32v1-none/release/credential_registry.wasm"
        );
    }
    #[allow(clippy::too_many_arguments)]
    mod rs_wasm {
        soroban_sdk::contractimport!(
            file = "../../target/wasm32v1-none/release/reputation_score.wasm"
        );
    }

    #[test]
    fn full_cross_contract_profile() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| li.timestamp = 100);

        let admin = Address::generate(&env);
        let issuer = Address::generate(&env);
        let oracle = Address::generate(&env);
        let user = Address::generate(&env);

        let sb_id = env.register(sb_wasm::WASM, ());
        let sb = sb_wasm::Client::new(&env, &sb_id);
        sb.initialize(&admin);

        let cr_id = env.register(cr_wasm::WASM, ());
        let cr = cr_wasm::Client::new(&env, &cr_id);
        cr.initialize(&admin);
        cr.add_issuer(&issuer);

        let rs_id = env.register(rs_wasm::WASM, ());
        let rs = rs_wasm::Client::new(&env, &rs_id);
        rs.initialize(&admin);
        rs.add_oracle(&oracle);

        let agg_id = env.register(IdentityAggregator, ());
        let agg = IdentityAggregatorClient::new(&env, &agg_id);
        agg.initialize(&admin, &sb_id, &cr_id, &rs_id);

        // Initial state: empty profile
        let initial = agg.profile(&user);
        assert!(!initial.has_soulbound);
        assert_eq!(initial.credential_count, 0);
        assert_eq!(initial.reputation_score, 0);
        assert!(!agg.has_token(&user));

        // Mint SBT + issue 2 credentials (1 permanent, 1 expiring at t=150) + submit signals
        sb.mint(&user, &String::from_str(&env, "ipfs://QmIdentity"));
        let hash = Bytes::from_slice(&env, &[7u8; 32]);
        cr.issue(&issuer, &user, &String::from_str(&env, "KYC"), &hash, &0u64);
        cr.issue(
            &issuer,
            &user,
            &String::from_str(&env, "ProofOfHumanity"),
            &hash,
            &150u64,
        );
        rs.submit_signals(&oracle, &user, &80, &60, &40, &50, &20);
        // Expected score: (80*250 + 60*300 + 40*150 + 50*150 + 20*150) / 100
        // = (20000 + 18000 + 6000 + 7500 + 3000) / 100 = 545

        let active = agg.profile(&user);
        assert!(active.has_soulbound);
        assert_eq!(active.credential_count, 2);
        assert_eq!(active.reputation_score, 545);
        assert!(agg.has_token(&user));

        // Advance time past t=150: ProofOfHumanity expires, leaving 1 active credential
        env.ledger().with_mut(|li| li.timestamp = 200);
        let after_expiry = agg.profile(&user);
        assert_eq!(after_expiry.credential_count, 1);
    }

    #[test]
    fn double_init_fails() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(IdentityAggregator, ());
        let client = IdentityAggregatorClient::new(&env, &id);
        let admin = Address::generate(&env);
        let sb = Address::generate(&env);
        let cr = Address::generate(&env);
        let rs = Address::generate(&env);
        client.initialize(&admin, &sb, &cr, &rs);
        assert_eq!(
            client.try_initialize(&admin, &sb, &cr, &rs),
            Err(Ok(Error::AlreadyInitialized))
        );
    }

    #[test]
    fn update_contract_rejects_admin_key() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(IdentityAggregator, ());
        let client = IdentityAggregatorClient::new(&env, &id);
        let admin = Address::generate(&env);
        let sb = Address::generate(&env);
        let cr = Address::generate(&env);
        let rs = Address::generate(&env);
        client.initialize(&admin, &sb, &cr, &rs);
        assert_eq!(
            client.try_update_contract(&DataKey::Admin, &Address::generate(&env)),
            Err(Ok(Error::InvalidInput))
        );
    }
}
