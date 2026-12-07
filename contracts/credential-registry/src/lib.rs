//! # Credential Registry Contract
//!
//! Issues and verifies W3C-style Verifiable Credentials anchored on Stellar.
//!
//! ## Design (inspired by Gitcoin Passport "stamps" + Privado ID attestations)
//! - Issuers are whitelisted by admin; they can be removed
//! - Each credential has a type, subject, issuer, expiry, and a content hash
//! - Credentials are keyed by (subject, credential_type) — one active credential
//!   per type per subject
//! - A live credential can only be updated by the issuer that originally issued
//!   it; another whitelisted issuer cannot silently overwrite it. Once it has
//!   expired (and is therefore already invalid), another whitelisted issuer may
//!   replace it so an unavailable issuer cannot block the credential type.
//! - Self-issued credentials are rejected to limit trivial sybil signals
//! - Expired credentials are treated as invalid without explicit removal
//!
//! ## Contributor Guide
//! - `add_issuer` / `remove_issuer` → admin manages the issuer set
//! - `issue`        → whitelisted issuer creates a credential for a subject
//! - `revoke`       → issuer or admin revokes a credential
//! - `verify`       → true if credential exists and is not expired
//! - `get`          → fetch full credential data
//! - `credential_count` → active credential count for a subject
//! - `transfer_admin` → rotate admin (e.g. to a timelock controller)

#![no_std]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Bytes, Env, String, Vec,
};

// ── TTL policy ───────────────────────────────────────────────────────────────
const TTL_THRESHOLD: u32 = 100;
const TTL_EXTEND_TO: u32 = 100_000;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Issuer(Address),
    Credential(Address, String), // (subject, credential_type)
    SubjectTypes(Address),       // credential types held by a subject
}

// ── Data types ────────────────────────────────────────────────────────────────

#[contracttype]
#[derive(Clone)]
pub struct Credential {
    pub issuer: Address,
    pub subject: Address,
    /// e.g. "KYC", "ProofOfHumanity", "GitContributor", "StellarDeveloper"
    pub credential_type: String,
    /// SHA-256 hash of the off-chain credential document (must be 32 bytes)
    pub content_hash: Bytes,
    pub issued_at: u64,
    /// 0 = no expiry
    pub expires_at: u64,
}

// ── Contract ──────────────────────────────────────────────────────────────────

#[contract]
pub struct CredentialRegistry;

#[contractimpl]
impl CredentialRegistry {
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

    /// Whitelist a trusted credential issuer.
    pub fn add_issuer(env: Env, issuer: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Issuer(issuer.clone()), &true);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("addissuer"),), (issuer,));
    }

    /// Remove an issuer from the whitelist. Existing credentials remain valid
    /// (and revocable by admin) until explicitly revoked.
    pub fn remove_issuer(env: Env, issuer: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage()
            .instance()
            .remove(&DataKey::Issuer(issuer.clone()));
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("rmissuer"),), (issuer,));
    }

    /// Returns true if `issuer` is whitelisted.
    pub fn is_issuer(env: Env, issuer: Address) -> bool {
        let trusted = env
            .storage()
            .instance()
            .get(&DataKey::Issuer(issuer))
            .unwrap_or(false);
        if trusted {
            bump_instance(&env);
        }
        trusted
    }

    /// Issue a verifiable credential to `subject`.
    pub fn issue(
        env: Env,
        issuer: Address,
        subject: Address,
        credential_type: String,
        content_hash: Bytes,
        expires_at: u64,
    ) {
        issuer.require_auth();

        let is_trusted: bool = env
            .storage()
            .instance()
            .get(&DataKey::Issuer(issuer.clone()))
            .unwrap_or(false);
        if !is_trusted {
            panic!("issuer not whitelisted");
        }
        if issuer == subject {
            panic!("self-issued credentials are not allowed");
        }
        if credential_type.is_empty() {
            panic!("credential type cannot be empty");
        }
        if content_hash.len() != 32 {
            panic!("content hash must be 32 bytes");
        }
        let now = env.ledger().timestamp();
        if expires_at != 0 && expires_at <= now {
            panic!("expiry must be in the future");
        }

        let key = DataKey::Credential(subject.clone(), credential_type.clone());
        if let Some(existing) = env.storage().persistent().get::<DataKey, Credential>(&key) {
            // Only the owning issuer may replace an active credential. An
            // expired credential is already invalid, so another whitelisted
            // issuer may supersede it rather than leaving the subject stuck
            // if the original issuer is removed or goes offline.
            if existing.issuer != issuer && !is_expired(&existing, now) {
                panic!("credential already issued by another issuer");
            }
        }

        let cred = Credential {
            issuer: issuer.clone(),
            subject: subject.clone(),
            credential_type: credential_type.clone(),
            content_hash,
            issued_at: now,
            expires_at,
        };
        env.storage().persistent().set(&key, &cred);
        bump_persistent(&env, &key);
        add_subject_type(&env, &subject, &credential_type);
        env.events().publish(
            (symbol_short!("issue"),),
            (subject, credential_type, issuer),
        );
    }

    /// Revoke a credential. Callable by the original issuer or admin.
    pub fn revoke(env: Env, caller: Address, subject: Address, credential_type: String) {
        caller.require_auth();
        let admin = read_admin(&env);
        let key = DataKey::Credential(subject.clone(), credential_type.clone());

        let cred: Credential = match env.storage().persistent().get(&key) {
            Some(cred) => cred,
            None => panic!("credential not found"),
        };
        if caller != admin && caller != cred.issuer {
            panic!("unauthorized");
        }
        env.storage().persistent().remove(&key);
        remove_subject_type(&env, &subject, &credential_type);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("revoke"),), (subject, credential_type));
    }

    /// Returns true if the credential exists and has not expired.
    pub fn verify(env: Env, subject: Address, credential_type: String) -> bool {
        let key = DataKey::Credential(subject, credential_type);
        match env.storage().persistent().get::<DataKey, Credential>(&key) {
            Some(cred) => {
                bump_persistent(&env, &key);
                cred.expires_at == 0 || cred.expires_at > env.ledger().timestamp()
            }
            None => false,
        }
    }

    /// Returns true if a credential exists, regardless of expiry.
    /// Used by the SDK to return `null` instead of provoking a host panic.
    pub fn has(env: Env, subject: Address, credential_type: String) -> bool {
        let key = DataKey::Credential(subject, credential_type);
        if env.storage().persistent().has(&key) {
            bump_persistent(&env, &key);
            true
        } else {
            false
        }
    }

    /// Fetch full credential data, panicking if not found.
    pub fn get(env: Env, subject: Address, credential_type: String) -> Credential {
        let key = DataKey::Credential(subject, credential_type);
        if !env.storage().persistent().has(&key) {
            panic!("credential not found");
        }
        bump_persistent(&env, &key);
        env.storage().persistent().get(&key).unwrap()
    }

    /// Number of *active* credential types held by `subject`.
    /// Expired credentials are excluded even before they are revoked.
    pub fn credential_count(env: Env, subject: Address) -> u32 {
        let types_key = DataKey::SubjectTypes(subject.clone());
        let types: Vec<String> = match env.storage().persistent().get(&types_key) {
            Some(types) => types,
            None => return 0,
        };
        bump_persistent(&env, &types_key);

        let now = env.ledger().timestamp();
        let mut active = 0;
        for i in 0..types.len() {
            let credential_type = types.get(i).unwrap();
            let key = DataKey::Credential(subject.clone(), credential_type);
            if let Some(cred) = env.storage().persistent().get::<DataKey, Credential>(&key) {
                if cred.expires_at == 0 || cred.expires_at > now {
                    active += 1;
                }
            }
        }
        active
    }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

fn read_admin(env: &Env) -> Address {
    match env.storage().instance().get(&DataKey::Admin) {
        Some(admin) => admin,
        None => panic!("not initialized"),
    }
}

/// `expires_at == 0` means the credential never expires.
fn is_expired(cred: &Credential, now: u64) -> bool {
    cred.expires_at != 0 && cred.expires_at <= now
}

fn add_subject_type(env: &Env, subject: &Address, credential_type: &String) {
    let key = DataKey::SubjectTypes(subject.clone());
    let mut types: Vec<String> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or(Vec::new(env));
    if !contains_type(&types, credential_type) {
        types.push_back(credential_type.clone());
        env.storage().persistent().set(&key, &types);
        bump_persistent(env, &key);
    }
}

fn remove_subject_type(env: &Env, subject: &Address, credential_type: &String) {
    let key = DataKey::SubjectTypes(subject.clone());
    let mut types: Vec<String> = match env.storage().persistent().get(&key) {
        Some(types) => types,
        None => return,
    };
    for i in 0..types.len() {
        if &types.get(i).unwrap() == credential_type {
            types.remove(i);
            break;
        }
    }
    if types.is_empty() {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &types);
        bump_persistent(env, &key);
    }
}

fn contains_type(types: &Vec<String>, credential_type: &String) -> bool {
    for i in 0..types.len() {
        if &types.get(i).unwrap() == credential_type {
            return true;
        }
    }
    false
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
    use soroban_sdk::{Bytes, Env, String};

    fn setup() -> (Env, Address, Address, CredentialRegistryClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register_contract(None, CredentialRegistry);
        let client = CredentialRegistryClient::new(&env, &id);
        let admin = Address::generate(&env);
        let issuer = Address::generate(&env);
        client.initialize(&admin);
        client.add_issuer(&issuer);
        (env, admin, issuer, client)
    }

    fn hash(env: &Env) -> Bytes {
        Bytes::from_slice(env, &[0u8; 32])
    }

    #[test]
    fn issue_and_verify() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &0u64);
        assert!(client.verify(&subject, &ctype));
        assert_eq!(client.credential_count(&subject), 1);
        let cred = client.get(&subject, &ctype);
        assert_eq!(cred.issuer, issuer);
        assert_eq!(cred.subject, subject);
        assert_eq!(cred.credential_type, ctype);
    }

    #[test]
    fn expired_credential_is_invalid() {
        let (env, _admin, issuer, client) = setup();
        env.ledger().set_timestamp(1_000);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &2_000u64);
        assert!(client.verify(&subject, &ctype));
        assert_eq!(client.credential_count(&subject), 1);
        env.ledger().set_timestamp(3_000);
        assert!(!client.verify(&subject, &ctype));
        assert_eq!(client.credential_count(&subject), 0);
    }

    #[test]
    #[should_panic(expected = "issuer not whitelisted")]
    fn untrusted_issuer_fails() {
        let (env, _admin, _issuer, client) = setup();
        let rogue = Address::generate(&env);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&rogue, &subject, &ctype, &hash(&env), &0u64);
    }

    #[test]
    #[should_panic(expected = "another issuer")]
    fn second_issuer_cannot_overwrite() {
        let (env, _admin, issuer, client) = setup();
        let issuer2 = Address::generate(&env);
        client.add_issuer(&issuer2);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &0u64);
        client.issue(&issuer2, &subject, &ctype, &hash(&env), &0u64);
    }

    #[test]
    fn expired_credential_can_be_replaced_by_another_issuer() {
        let (env, _admin, issuer, client) = setup();
        let issuer2 = Address::generate(&env);
        client.add_issuer(&issuer2);
        env.ledger().set_timestamp(1_000);
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &2_000u64);

        // The credential expires while the original issuer is still the only
        // one able to replace it. A second whitelisted issuer must then be able
        // to re-issue the type instead of being permanently blocked.
        env.ledger().set_timestamp(3_000);
        client.issue(&issuer2, &subject, &ctype, &hash(&env), &0u64);

        let cred = client.get(&subject, &ctype);
        assert_eq!(cred.issuer, issuer2);
        assert!(client.verify(&subject, &ctype));
        assert_eq!(client.credential_count(&subject), 1);
    }

    #[test]
    #[should_panic(expected = "self-issued")]
    fn self_issued_credential_is_rejected() {
        let (env, _admin, issuer, client) = setup();
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &issuer, &ctype, &hash(&env), &0u64);
    }

    #[test]
    #[should_panic(expected = "32 bytes")]
    fn short_hash_is_rejected() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(
            &issuer,
            &subject,
            &ctype,
            &Bytes::from_slice(&env, &[1u8; 31]),
            &0u64,
        );
    }

    #[test]
    fn issuer_can_revoke_and_count_drops() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &0u64);
        client.revoke(&issuer, &subject, &ctype);
        assert!(!client.verify(&subject, &ctype));
        assert!(!client.has(&subject, &ctype));
        assert_eq!(client.credential_count(&subject), 0);
    }

    #[test]
    #[should_panic(expected = "unauthorized")]
    fn stranger_cannot_revoke() {
        let (env, _admin, issuer, client) = setup();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        client.issue(&issuer, &subject, &ctype, &hash(&env), &0u64);
        client.revoke(&Address::generate(&env), &subject, &ctype);
    }

    #[test]
    fn removed_issuer_cannot_issue() {
        let (env, _admin, issuer, client) = setup();
        client.remove_issuer(&issuer);
        assert!(!client.is_issuer(&issuer));
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        assert!(client
            .try_issue(&issuer, &subject, &ctype, &hash(&env), &0u64)
            .is_err());
    }

    #[test]
    fn admin_transfer_rotates_control() {
        let (env, _admin, _issuer, client) = setup();
        let new_admin = Address::generate(&env);
        client.transfer_admin(&new_admin);
        assert_eq!(client.admin(), new_admin);
        // The new admin can manage the issuer set.
        let next_issuer = Address::generate(&env);
        client.add_issuer(&next_issuer);
        assert!(client.is_issuer(&next_issuer));
    }

    #[test]
    fn unauthorized_issuer_management_is_rejected() {
        let (env, _admin, _issuer, client) = setup();
        env.mock_auths(&[]);
        assert!(client.try_add_issuer(&Address::generate(&env)).is_err());
    }

    /// Gas baseline for issue/verify/revoke. Run with:
    ///   cargo test -p credential-registry benchmark_gas -- --ignored --nocapture
    #[test]
    #[ignore = "gas benchmark"]
    fn benchmark_gas_core_paths() {
        let (env, _admin, issuer, client) = setup();
        env.budget().reset_unlimited();
        let subject = Address::generate(&env);
        let ctype = String::from_str(&env, "KYC");
        let content = Bytes::from_slice(&env, &[3u8; 32]);

        let cpu_before = env.budget().cpu_instruction_cost();
        let mem_before = env.budget().memory_bytes_cost();
        client.issue(&issuer, &subject, &ctype, &content, &0u64);
        let issue_cpu = env.budget().cpu_instruction_cost() - cpu_before;
        let issue_mem = env.budget().memory_bytes_cost() - mem_before;

        let cpu_before = env.budget().cpu_instruction_cost();
        let mem_before = env.budget().memory_bytes_cost();
        assert!(client.verify(&subject, &ctype));
        let verify_cpu = env.budget().cpu_instruction_cost() - cpu_before;
        let verify_mem = env.budget().memory_bytes_cost() - mem_before;

        let cpu_before = env.budget().cpu_instruction_cost();
        let mem_before = env.budget().memory_bytes_cost();
        client.revoke(&issuer, &subject, &ctype);
        let revoke_cpu = env.budget().cpu_instruction_cost() - cpu_before;
        let revoke_mem = env.budget().memory_bytes_cost() - mem_before;

        std::println!(
            "gas credentials.issue cpu={issue_cpu} mem={issue_mem}; verify cpu={verify_cpu} mem={verify_mem}; revoke cpu={revoke_cpu} mem={revoke_mem}"
        );
        assert!(issue_cpu < 50_000_000);
        assert!(verify_cpu < 50_000_000);
        assert!(revoke_cpu < 50_000_000);
    }
}
