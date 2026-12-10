//! # M-of-N Multisig Governance Contract
//!
//! Supports configurable M-of-N (e.g. 2-of-3) multi-signature governance
//! for protocol administration and timelock scheduling.

#![no_std]

use shared::{
    Error, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Symbol, Val, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Signers,
    Threshold,
    NextProposalId,
    Proposal(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proposal {
    pub id: u64,
    pub proposer: Address,
    pub target: Address,
    pub fn_name: Symbol,
    pub args: Vec<Val>,
    pub approvals: Vec<Address>,
    pub executed: bool,
    pub cancelled: bool,
    pub created_at: u64,
}

fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_BUMP);
}

fn require_signer(env: &Env, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    extend_instance(env);
    let signers: Vec<Address> = env
        .storage()
        .instance()
        .get(&DataKey::Signers)
        .ok_or(Error::NotFound)?;
    if !signers.contains(caller) {
        return Err(Error::Unauthorized);
    }
    Ok(())
}

#[contract]
pub struct Multisig;

#[contractimpl]
impl Multisig {
    /// Initialize with a unique list of `signers` and an approval `threshold` (1 <= threshold <= len).
    pub fn initialize(env: Env, signers: Vec<Address>, threshold: u32) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Signers) {
            return Err(Error::AlreadyInitialized);
        }
        if signers.is_empty() || threshold == 0 || threshold > signers.len() {
            return Err(Error::InvalidInput);
        }
        // Reject duplicate signers
        let mut seen: Vec<Address> = Vec::new(&env);
        for s in signers.iter() {
            if seen.contains(&s) {
                return Err(Error::InvalidInput);
            }
            seen.push_back(s);
        }

        env.storage().instance().set(&DataKey::Signers, &signers);
        env.storage()
            .instance()
            .set(&DataKey::Threshold, &threshold);
        env.storage()
            .instance()
            .set(&DataKey::NextProposalId, &0u64);
        extend_instance(&env);
        env.events()
            .publish((symbol_short!("init"),), (threshold, signers.len()));
        Ok(())
    }

    /// Create a new governance proposal. Proposer's approval is recorded automatically.
    pub fn propose(
        env: Env,
        proposer: Address,
        target: Address,
        fn_name: Symbol,
        args: Vec<Val>,
    ) -> Result<u64, Error> {
        require_signer(&env, &proposer)?;

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextProposalId)
            .ok_or(Error::NotFound)?;
        let next_id = id.checked_add(1).ok_or(Error::InvalidInput)?;
        env.storage()
            .instance()
            .set(&DataKey::NextProposalId, &next_id);

        let mut approvals = Vec::new(&env);
        approvals.push_back(proposer.clone());

        let proposal = Proposal {
            id,
            proposer: proposer.clone(),
            target,
            fn_name,
            args,
            approvals,
            executed: false,
            cancelled: false,
            created_at: env.ledger().timestamp(),
        };

        let key = DataKey::Proposal(id);
        env.storage().persistent().set(&key, &proposal);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        env.events()
            .publish((symbol_short!("propose"),), (id, proposer));
        Ok(id)
    }

    /// Approve an existing pending proposal.
    pub fn approve(env: Env, signer: Address, proposal_id: u64) -> Result<(), Error> {
        require_signer(&env, &signer)?;

        let key = DataKey::Proposal(proposal_id);
        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;

        if proposal.executed || proposal.cancelled {
            return Err(Error::InvalidState);
        }
        if proposal.approvals.contains(&signer) {
            return Err(Error::AlreadyExists);
        }

        proposal.approvals.push_back(signer.clone());
        env.storage().persistent().set(&key, &proposal);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        env.events()
            .publish((symbol_short!("approve"),), (proposal_id, signer));
        Ok(())
    }

    /// Execute an approved proposal once `approvals.len() >= threshold`.
    pub fn execute(env: Env, executor: Address, proposal_id: u64) -> Result<Val, Error> {
        require_signer(&env, &executor)?;

        let threshold: u32 = env
            .storage()
            .instance()
            .get(&DataKey::Threshold)
            .ok_or(Error::NotFound)?;

        let key = DataKey::Proposal(proposal_id);
        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;

        if proposal.executed || proposal.cancelled {
            return Err(Error::InvalidState);
        }
        if proposal.approvals.len() < threshold {
            return Err(Error::InsufficientQuorum);
        }

        // Checks-Effects-Interactions: mark executed before external invocation
        proposal.executed = true;
        env.storage().persistent().set(&key, &proposal);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        let result: Val = env.invoke_contract(&proposal.target, &proposal.fn_name, proposal.args);
        env.events()
            .publish((symbol_short!("execute"),), (proposal_id, executor));
        Ok(result)
    }

    /// Cancel a pending proposal. Callable by any signer.
    pub fn cancel(env: Env, caller: Address, proposal_id: u64) -> Result<(), Error> {
        require_signer(&env, &caller)?;

        let key = DataKey::Proposal(proposal_id);
        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;

        if proposal.executed || proposal.cancelled {
            return Err(Error::InvalidState);
        }

        proposal.cancelled = true;
        env.storage().persistent().set(&key, &proposal);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        env.events()
            .publish((symbol_short!("cancel"),), (proposal_id, caller));
        Ok(())
    }

    /// Upgrade multisig WASM. Only callable via self-invocation from an approved proposal.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        extend_instance(&env);
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    pub fn signers(env: Env) -> Result<Vec<Address>, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Signers)
            .ok_or(Error::NotFound)
    }

    pub fn threshold(env: Env) -> Result<u32, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Threshold)
            .ok_or(Error::NotFound)
    }

    pub fn get_proposal(env: Env, proposal_id: u64) -> Result<Proposal, Error> {
        extend_instance(&env);
        let key = DataKey::Proposal(proposal_id);
        let proposal: Proposal = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(proposal)
    }

    pub fn extend_proposal_ttl(env: Env, proposal_id: u64) -> Result<(), Error> {
        extend_instance(&env);
        let key = DataKey::Proposal(proposal_id);
        if !env.storage().persistent().has(&key) {
            return Err(Error::NotFound);
        }
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::{contract, contractimpl, vec, IntoVal};

    #[contract]
    pub struct DummyTarget;

    #[contractimpl]
    impl DummyTarget {
        pub fn set_val(env: Env, caller: Address, value: u32) -> u32 {
            caller.require_auth();
            env.storage().instance().set(&symbol_short!("v"), &value);
            value
        }

        pub fn get_val(env: Env) -> u32 {
            env.storage()
                .instance()
                .get(&symbol_short!("v"))
                .unwrap_or(0)
        }
    }

    fn setup_2_of_3() -> (
        Env,
        Address,
        Address,
        Address,
        MultisigClient<'static>,
        DummyTargetClient<'static>,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let ms_id = env.register(Multisig, ());
        let ms = MultisigClient::new(&env, &ms_id);

        let target_id = env.register(DummyTarget, ());
        let target = DummyTargetClient::new(&env, &target_id);

        let s1 = Address::generate(&env);
        let s2 = Address::generate(&env);
        let s3 = Address::generate(&env);
        let signers = vec![&env, s1.clone(), s2.clone(), s3.clone()];
        ms.initialize(&signers, &2u32);

        (env, s1, s2, s3, ms, target, target_id)
    }

    #[test]
    fn reject_duplicate_signers_and_bad_threshold() {
        let env = Env::default();
        let ms_id = env.register(Multisig, ());
        let ms = MultisigClient::new(&env, &ms_id);
        let s1 = Address::generate(&env);
        let s2 = Address::generate(&env);

        assert_eq!(
            ms.try_initialize(&vec![&env, s1.clone(), s1.clone()], &2u32),
            Err(Ok(Error::InvalidInput))
        );
        assert_eq!(
            ms.try_initialize(&vec![&env, s1.clone(), s2.clone()], &0u32),
            Err(Ok(Error::InvalidInput))
        );
        assert_eq!(
            ms.try_initialize(&vec![&env, s1, s2], &3u32),
            Err(Ok(Error::InvalidInput))
        );
    }

    #[test]
    fn propose_approve_and_execute_2_of_3() {
        let (env, s1, s2, _s3, ms, target, target_id) = setup_2_of_3();
        let args: Vec<Val> = vec![
            &env,
            ms.address.clone().into_val(&env),
            42u32.into_val(&env),
        ];

        let pid = ms.propose(&s1, &target_id, &Symbol::new(&env, "set_val"), &args);
        // 1-of-2 approvals: execute must fail
        assert!(matches!(
            ms.try_execute(&s1, &pid),
            Err(Ok(Error::InsufficientQuorum))
        ));

        // Duplicate approval by s1 fails
        assert_eq!(ms.try_approve(&s1, &pid), Err(Ok(Error::AlreadyExists)));

        // Second signer approves -> 2-of-3 reached
        ms.approve(&s2, &pid);
        ms.execute(&s2, &pid);
        assert_eq!(target.get_val(), 42);

        // Replay execution fails
        assert!(matches!(
            ms.try_execute(&s1, &pid),
            Err(Ok(Error::InvalidState))
        ));
    }

    #[test]
    fn non_signer_rejected() {
        let (env, _s1, _s2, _s3, ms, _target, target_id) = setup_2_of_3();
        let outsider = Address::generate(&env);
        let args: Vec<Val> = vec![&env];
        assert_eq!(
            ms.try_propose(&outsider, &target_id, &Symbol::new(&env, "get_val"), &args),
            Err(Ok(Error::Unauthorized))
        );
    }

    #[test]
    fn cancel_prevents_execution() {
        let (env, s1, s2, s3, ms, _target, target_id) = setup_2_of_3();
        let args: Vec<Val> = vec![
            &env,
            ms.address.clone().into_val(&env),
            99u32.into_val(&env),
        ];
        let pid = ms.propose(&s1, &target_id, &Symbol::new(&env, "set_val"), &args);
        ms.approve(&s2, &pid);
        ms.cancel(&s3, &pid);
        assert!(matches!(
            ms.try_execute(&s1, &pid),
            Err(Ok(Error::InvalidState))
        ));
    }
}
