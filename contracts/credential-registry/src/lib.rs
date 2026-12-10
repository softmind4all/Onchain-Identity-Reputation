//! # Credential Registry Contract
//!
//! Issues and verifies W3C-style Verifiable Credentials anchored on Stellar.
//!
//! ## Design
//! - Issuers are whitelisted by admin and can be removed via `remove_issuer`
//! - Each credential has a type, subject, issuer, expiry, and a 32-byte SHA-256 content hash
//! - Credentials are keyed by `(subject, credential_type)` — one active credential
//!   per type per subject; only the original issuer may renew/overwrite an active slot
//! - Expired credentials are treated as invalid without needing explicit removal
//! - Per-subject type index enables `active_count` queries for `identity-aggregator`

#![no_std]

use shared::{
    Error, CREDENTIAL_COMMITMENT_DOMAIN, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD,
    PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Bytes, BytesN, Env, String, Vec,
};

const MAX_TYPE_LEN: u32 = 64;
const HASH_LEN: u32 = 32;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Issuer(Address),
    Credential(Address, String), // (subject, credential_type)
    SubjectTypes(Address),       // Vec<String> of credential types for subject
}

// ── Data types ────────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Credential {
    pub issuer: Address,
    pub subject: Address,
    /// e.g. "KYC", "ProofOfHumanity", "GitContributor", "StellarDeveloper"
    pub credential_type: String,
    /// SHA-256 hash (32 bytes) of the off-chain credential document
    pub content_hash: Bytes,
    pub issued_at: u64,
    /// 0 = no expiry
    pub expires_at: u64,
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

fn is_cred_active(env: &Env, cred: &Credential) -> bool {
    cred.expires_at == 0 || cred.expires_at > env.ledger().timestamp()
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct CredentialRegistry;

#[contractimpl]
impl CredentialRegistry {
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

    /// Whitelist a trusted credential issuer.
    pub fn add_issuer(env: Env, issuer: Address) -> Result<(), Error> {
        require_admin(&env)?;
        env.storage()
            .instance()
            .set(&DataKey::Issuer(issuer.clone()), &true);
        env.events().publish((symbol_short!("add_iss"),), (issuer,));
        Ok(())
    }

    /// Remove a credential issuer from the whitelist.
    pub fn remove_issuer(env: Env, issuer: Address) -> Result<(), Error> {
        require_admin(&env)?;
        let key = DataKey::Issuer(issuer.clone());
        if !env.storage().instance().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage().instance().remove(&key);
        env.events().publish((symbol_short!("rem_iss"),), (issuer,));
        Ok(())
    }

    /// Check whether `issuer` is currently whitelisted.
    pub fn is_issuer(env: Env, issuer: Address) -> bool {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Issuer(issuer))
            .unwrap_or(false)
    }

    /// Issue a verifiable credential to `subject`.
    pub fn issue(
        env: Env,
        issuer: Address,
        subject: Address,
        credential_type: String,
        content_hash: Bytes,
        expires_at: u64,
    ) -> Result<(), Error> {
        issuer.require_auth();
        extend_instance(&env);

        let is_trusted: bool = env
            .storage()
            .instance()
            .get(&DataKey::Issuer(issuer.clone()))
            .unwrap_or(false);
        if !is_trusted {
            return Err(Error::Unauthorized);
        }

        if credential_type.is_empty() || credential_type.len() > MAX_TYPE_LEN {
            return Err(Error::InvalidInput);
        }
        if content_hash.len() != HASH_LEN {
            return Err(Error::InvalidInput);
        }
        if expires_at != 0 && expires_at <= env.ledger().timestamp() {
            return Err(Error::Expired);
        }

        let cred_key = DataKey::Credential(subject.clone(), credential_type.clone());
        if let Some(existing) = env
            .storage()
            .persistent()
            .get::<DataKey, Credential>(&cred_key)
        {
            if is_cred_active(&env, &existing) && existing.issuer != issuer {
                return Err(Error::AlreadyExists);
            }
        }

        let cred = Credential {
            issuer: issuer.clone(),
            subject: subject.clone(),
            credential_type: credential_type.clone(),
            content_hash,
            issued_at: env.ledger().timestamp(),
            expires_at,
        };
        env.storage().persistent().set(&cred_key, &cred);
        env.storage().persistent().extend_ttl(
            &cred_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        let types_key = DataKey::SubjectTypes(subject.clone());
        let mut types: Vec<String> = env
            .storage()
            .persistent()
            .get(&types_key)
            .unwrap_or_else(|| Vec::new(&env));
        if !types.contains(&credential_type) {
            types.push_back(credential_type.clone());
            env.storage().persistent().set(&types_key, &types);
        }
        env.storage().persistent().extend_ttl(
            &types_key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_BUMP,
        );

        env.events()
            .publish((symbol_short!("issue"),), (subject, credential_type));
        Ok(())
    }

    /// Revoke a credential. Callable by the original issuer or admin.
    pub fn revoke(
        env: Env,
        caller: Address,
        subject: Address,
        credential_type: String,
    ) -> Result<(), Error> {
        caller.require_auth();
        extend_instance(&env);

        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotFound)?;
        let cred_key = DataKey::Credential(subject.clone(), credential_type.clone());

        let cred: Credential = env
            .storage()
            .persistent()
            .get(&cred_key)
            .ok_or(Error::NotFound)?;
        if caller != admin && caller != cred.issuer {
            return Err(Error::Unauthorized);
        }

        env.storage().persistent().remove(&cred_key);

        let types_key = DataKey::SubjectTypes(subject.clone());
        if let Some(types) = env
            .storage()
            .persistent()
            .get::<DataKey, Vec<String>>(&types_key)
        {
            let mut updated = Vec::new(&env);
            for t in types.iter() {
                if t != credential_type {
                    updated.push_back(t);
                }
            }
            if updated.is_empty() {
                env.storage().persistent().remove(&types_key);
            } else {
                env.storage().persistent().set(&types_key, &updated);
                env.storage().persistent().extend_ttl(
                    &types_key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
            }
        }

        env.events()
            .publish((symbol_short!("revoke"),), (subject, credential_type));
        Ok(())
    }

    /// Returns true if the credential exists and has not expired.
    pub fn verify(env: Env, subject: Address, credential_type: String) -> bool {
        extend_instance(&env);
        let key = DataKey::Credential(subject, credential_type);
        match env.storage().persistent().get::<DataKey, Credential>(&key) {
            Some(cred) => {
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                is_cred_active(&env, &cred)
            }
            None => false,
        }
    }

    /// Fetch full credential data.
    pub fn get(env: Env, subject: Address, credential_type: String) -> Result<Credential, Error> {
        extend_instance(&env);
        let key = DataKey::Credential(subject, credential_type);
        let cred: Credential = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(cred)
    }

    /// Returns the number of currently active (non-expired) credentials for `subject`.
    pub fn active_count(env: Env, subject: Address) -> u32 {
        extend_instance(&env);
        let types_key = DataKey::SubjectTypes(subject.clone());
        let types: Vec<String> = match env.storage().persistent().get(&types_key) {
            Some(t) => {
                env.storage().persistent().extend_ttl(
                    &types_key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                t
            }
            None => return 0,
        };

        let mut count: u32 = 0;
        for ctype in types.iter() {
            let key = DataKey::Credential(subject.clone(), ctype);
            if let Some(cred) = env.storage().persistent().get::<DataKey, Credential>(&key) {
                if is_cred_active(&env, &cred) {
                    count += 1;
                }
            }
        }
        count
    }

    /// Compute a salted, domain-separated commitment for off-chain credential payloads.
    pub fn compute_commitment(
        env: Env,
        subject: Address,
        credential_type: String,
        salt: BytesN<32>,
        payload_hash: BytesN<32>,
    ) -> BytesN<32> {
        let domain = String::from_str(&env, CREDENTIAL_COMMITMENT_DOMAIN);
        let preimage = (domain, subject, credential_type, salt, payload_hash).to_xdr(&env);
        env.crypto().sha256(&preimage).to_bytes()
    }

    /// Verify that an active credential matches a salted, domain-separated commitment.
    pub fn verify_commitment(
        env: Env,
        subject: Address,
        credential_type: String,
        salt: BytesN<32>,
        payload_hash: BytesN<32>,
    ) -> bool {
        extend_instance(&env);
        let key = DataKey::Credential(subject.clone(), credential_type.clone());
        let cred: Credential = match env.storage().persistent().get(&key) {
            Some(c) => {
                env.storage().persistent().extend_ttl(
                    &key,
                    PERSISTENT_TTL_THRESHOLD,
                    PERSISTENT_TTL_BUMP,
                );
                c
            }
            None => return false,
        };
        if !is_cred_active(&env, &cred) {
            return false;
        }
        let expected =
            Self::compute_commitment(env.clone(), subject, credential_type, salt, payload_hash);
        let expected_bytes: Bytes = expected.into();
        cred.content_hash == expected_bytes
    }

    /// Explicitly extend TTL for a credential and its subject index (keeper maintenance).
    pub fn extend_credential_ttl(
        env: Env,
        subject: Address,
        credential_type: String,
    ) -> Result<(), Error> {
        extend_instance(&env);
        let key = DataKey::Credential(subject.clone(), credential_type);
        if !env.storage().persistent().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        let types_key = DataKey::SubjectTypes(subject);
        if env.storage().persistent().has(&types_key) {
            env.storage().persistent().extend_ttl(
                &types_key,
                PERSISTENT_TTL_THRESHOLD,
                PERSISTENT_TTL_BUMP,
            );
        }
        Ok(())
    }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{Bytes, Env, String};

    fn setup() -> (Env, Address, Address, CredentialRegistryClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register(CredentialRegistry, ());
        let client = CredentialRegistryClient::new(&env, &id);
        let admin = Address::generate(&env);
        let issuer = Address::generate(&env);
        client.initialize(&admin);
        client.add_issuer(&issuer);
        (env, admin, issuer, client)
    }

    #[test]
    fn issue_and_verify() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let hash = Bytes::from_slice(&env, &[1u8; 32]);
        client.issue(&issuer, &subject, &ctype, &hash, &0u64);
        assert!(client.verify(&subject, &ctype));
        assert_eq!(client.active_count(&subject), 1);
    }

    #[test]
    fn expired_credential_is_invalid() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let hash = Bytes::from_slice(&env, &[1u8; 32]);

        env.ledger().with_mut(|li| li.timestamp = 100);
        // Issuing with an already-expired timestamp fails
        assert_eq!(
            client.try_issue(&issuer, &subject, &ctype, &hash, &50u64),
            Err(Ok(Error::Expired))
        );

        // Issue valid until t=200, then advance ledger past expiry
        client.issue(&issuer, &subject, &ctype, &hash, &200u64);
        assert!(client.verify(&subject, &ctype));
        assert_eq!(client.active_count(&subject), 1);

        env.ledger().with_mut(|li| li.timestamp = 200);
        assert!(!client.verify(&subject, &ctype));
        assert_eq!(client.active_count(&subject), 0);
    }

    #[test]
    fn untrusted_issuer_fails() {
        let (env, _admin, _issuer, client) = setup();
        let rogue = Address::generate(&env);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let hash = Bytes::from_slice(&env, &[1u8; 32]);
        assert_eq!(
            client.try_issue(&rogue, &subject, &ctype, &hash, &0u64),
            Err(Ok(Error::Unauthorized))
        );
    }

    #[test]
    fn cross_issuer_overwrite_blocked() {
        let (env, _admin, issuer1, client) = setup();
        let issuer2 = Address::generate(&env);
        client.add_issuer(&issuer2);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let hash1 = Bytes::from_slice(&env, &[1u8; 32]);
        let hash2 = Bytes::from_slice(&env, &[2u8; 32]);

        client.issue(&issuer1, &subject, &ctype, &hash1, &0u64);
        assert_eq!(
            client.try_issue(&issuer2, &subject, &ctype, &hash2, &0u64),
            Err(Ok(Error::AlreadyExists))
        );
        // Original issuer can renew/update
        client.issue(&issuer1, &subject, &ctype, &hash2, &0u64);
        assert_eq!(client.get(&subject, &ctype).content_hash, hash2);
    }

    #[test]
    fn revoke_and_remove_issuer() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let hash = Bytes::from_slice(&env, &[1u8; 32]);

        client.issue(&issuer, &subject, &ctype, &hash, &0u64);
        assert_eq!(client.active_count(&subject), 1);

        client.revoke(&issuer, &subject, &ctype);
        assert!(!client.verify(&subject, &ctype));
        assert_eq!(client.active_count(&subject), 0);

        client.remove_issuer(&issuer);
        assert!(!client.is_issuer(&issuer));
        assert_eq!(
            client.try_issue(&issuer, &subject, &ctype, &hash, &0u64),
            Err(Ok(Error::Unauthorized))
        );
    }

    #[test]
    fn invalid_hash_length_rejected() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let bad_hash = Bytes::from_slice(&env, &[1u8; 16]);
        assert_eq!(
            client.try_issue(&issuer, &subject, &ctype, &bad_hash, &0u64),
            Err(Ok(Error::InvalidInput))
        );
    }

    #[test]
    fn salted_commitment_verifies_and_domain_separates() {
        let (env, admin, issuer, client) = setup();
        assert_eq!(client.admin(), admin);

        let subject1 = Address::generate(&env);
        let subject2 = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let salt = BytesN::from_array(&env, &[9u8; 32]);
        let payload_hash = BytesN::from_array(&env, &[4u8; 32]);

        let c1 = client.compute_commitment(&subject1, &ctype, &salt, &payload_hash);
        let c2 = client.compute_commitment(&subject2, &ctype, &salt, &payload_hash);
        assert_ne!(c1, c2);

        let c1_bytes: Bytes = c1.into();
        client.issue(&issuer, &subject1, &ctype, &c1_bytes, &0u64);
        assert!(client.verify_commitment(&subject1, &ctype, &salt, &payload_hash));

        // Wrong salt fails
        let wrong_salt = BytesN::from_array(&env, &[8u8; 32]);
        assert!(!client.verify_commitment(&subject1, &ctype, &wrong_salt, &payload_hash));

        // TTL extension works
        client.extend_credential_ttl(&subject1, &ctype);
    }
}
