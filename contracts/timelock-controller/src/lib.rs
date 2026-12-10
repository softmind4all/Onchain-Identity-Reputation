//! # Timelock Controller Contract
//!
//! Enforces a mandatory time delay between scheduling and executing
//! administrative operations on protocol contracts.
//!
//! ## Design
//! - Controlled by an `Admin` address (intended to be the `Multisig` contract)
//! - `schedule` records a deterministic operation hash and `ready_at = now + delay`
//! - `execute` enforces `now >= ready_at` and marks executed before cross-contract call
//! - `cancel` allows `Admin` to abort pending operations before execution
//! - `update_delay` and `upgrade` require self-auth (must be executed through timelock)

#![no_std]

use shared::{
    Error, INSTANCE_TTL_BUMP, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_THRESHOLD,
};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, BytesN, Env, Symbol, Val, Vec,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    MinDelay,
    Operation(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TimelockOperation {
    pub target: Address,
    pub fn_name: Symbol,
    pub args: Vec<Val>,
    pub ready_at: u64,
    pub executed: bool,
    pub cancelled: bool,
}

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

#[contract]
pub struct TimelockController;

#[contractimpl]
impl TimelockController {
    /// Initialize with an `admin` (e.g. multisig contract) and `min_delay` (seconds).
    pub fn initialize(env: Env, admin: Address, min_delay: u64) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::MinDelay, &min_delay);
        extend_instance(&env);
        env.events()
            .publish((symbol_short!("init"),), (admin, min_delay));
        Ok(())
    }

    /// Compute the deterministic operation ID for a call + salt.
    pub fn hash_operation(
        env: Env,
        target: Address,
        fn_name: Symbol,
        args: Vec<Val>,
        salt: BytesN<32>,
    ) -> BytesN<32> {
        let payload = (target, fn_name, args, salt).to_xdr(&env);
        env.crypto().sha256(&payload).to_bytes()
    }

    /// Schedule a timelocked operation. Returns its deterministic `op_id`.
    pub fn schedule(
        env: Env,
        target: Address,
        fn_name: Symbol,
        args: Vec<Val>,
        salt: BytesN<32>,
        delay: u64,
    ) -> Result<BytesN<32>, Error> {
        require_admin(&env)?;

        let min_delay: u64 = env
            .storage()
            .instance()
            .get(&DataKey::MinDelay)
            .ok_or(Error::NotFound)?;
        if delay < min_delay {
            return Err(Error::InvalidInput);
        }

        let op_id = Self::hash_operation(
            env.clone(),
            target.clone(),
            fn_name.clone(),
            args.clone(),
            salt,
        );
        let key = DataKey::Operation(op_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let ready_at = env
            .ledger()
            .timestamp()
            .checked_add(delay)
            .ok_or(Error::InvalidInput)?;

        let op = TimelockOperation {
            target,
            fn_name,
            args,
            ready_at,
            executed: false,
            cancelled: false,
        };
        env.storage().persistent().set(&key, &op);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        env.events()
            .publish((symbol_short!("schedule"),), (op_id.clone(), ready_at));
        Ok(op_id)
    }

    /// Execute a scheduled operation after `ready_at`.
    pub fn execute(env: Env, op_id: BytesN<32>) -> Result<Val, Error> {
        require_admin(&env)?;

        let key = DataKey::Operation(op_id.clone());
        let mut op: TimelockOperation = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;

        if op.executed || op.cancelled {
            return Err(Error::InvalidState);
        }
        if env.ledger().timestamp() < op.ready_at {
            return Err(Error::TimelockNotReady);
        }

        // Checks-Effects-Interactions: mark executed before cross-contract call
        op.executed = true;
        env.storage().persistent().set(&key, &op);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        let result: Val = env.invoke_contract(&op.target, &op.fn_name, op.args);
        env.events().publish((symbol_short!("execute"),), (op_id,));
        Ok(result)
    }

    /// Cancel a pending operation before execution.
    pub fn cancel(env: Env, op_id: BytesN<32>) -> Result<(), Error> {
        require_admin(&env)?;

        let key = DataKey::Operation(op_id.clone());
        let mut op: TimelockOperation = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;

        if op.executed || op.cancelled {
            return Err(Error::InvalidState);
        }

        op.cancelled = true;
        env.storage().persistent().set(&key, &op);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);

        env.events().publish((symbol_short!("cancel"),), (op_id,));
        Ok(())
    }

    /// Update minimum delay. Must be invoked via timelock self-execution.
    pub fn update_delay(env: Env, new_delay: u64) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        extend_instance(&env);
        env.storage().instance().set(&DataKey::MinDelay, &new_delay);
        env.events()
            .publish((symbol_short!("upd_dly"),), (new_delay,));
        Ok(())
    }

    /// Transfer admin authority to a new address (requires both current and new admin).
    pub fn transfer_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let old_admin = require_admin(&env)?;
        new_admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        env.events()
            .publish((symbol_short!("adm_xfer"),), (old_admin, new_admin));
        Ok(())
    }

    /// Upgrade timelock WASM. Must be invoked via timelock self-execution.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        extend_instance(&env);
        env.deployer().update_current_contract_wasm(new_wasm_hash);
        Ok(())
    }

    pub fn admin(env: Env) -> Result<Address, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotFound)
    }

    pub fn min_delay(env: Env) -> Result<u64, Error> {
        extend_instance(&env);
        env.storage()
            .instance()
            .get(&DataKey::MinDelay)
            .ok_or(Error::NotFound)
    }

    pub fn get_operation(env: Env, op_id: BytesN<32>) -> Result<TimelockOperation, Error> {
        extend_instance(&env);
        let key = DataKey::Operation(op_id);
        let op: TimelockOperation = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(Error::NotFound)?;
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_BUMP);
        Ok(op)
    }

    pub fn is_ready(env: Env, op_id: BytesN<32>) -> bool {
        extend_instance(&env);
        let key = DataKey::Operation(op_id);
        match env
            .storage()
            .persistent()
            .get::<DataKey, TimelockOperation>(&key)
        {
            Some(op) => !op.executed && !op.cancelled && env.ledger().timestamp() >= op.ready_at,
            None => false,
        }
    }

    pub fn extend_operation_ttl(env: Env, op_id: BytesN<32>) -> Result<(), Error> {
        extend_instance(&env);
        let key = DataKey::Operation(op_id);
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
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{contract, contractimpl, vec, IntoVal};

    #[contract]
    pub struct Target;

    #[contractimpl]
    impl Target {
        pub fn ping(env: Env, caller: Address, val: u32) -> u32 {
            caller.require_auth();
            env.storage().instance().set(&symbol_short!("p"), &val);
            val
        }

        pub fn value(env: Env) -> u32 {
            env.storage()
                .instance()
                .get(&symbol_short!("p"))
                .unwrap_or(0)
        }
    }

    fn setup() -> (
        Env,
        Address,
        TimelockControllerClient<'static>,
        TargetClient<'static>,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| li.timestamp = 1_000);

        let tl_id = env.register(TimelockController, ());
        let tl = TimelockControllerClient::new(&env, &tl_id);
        let target_id = env.register(Target, ());
        let target = TargetClient::new(&env, &target_id);

        let admin = Address::generate(&env);
        tl.initialize(&admin, &60u64);
        (env, admin, tl, target, target_id)
    }

    #[test]
    fn delay_enforced_and_execute_after_ready() {
        let (env, _admin, tl, target, target_id) = setup();
        let salt = BytesN::from_array(&env, &[1u8; 32]);
        let args: Vec<Val> = vec![
            &env,
            tl.address.clone().into_val(&env),
            77u32.into_val(&env),
        ];

        // Delay below min_delay rejected
        assert_eq!(
            tl.try_schedule(&target_id, &Symbol::new(&env, "ping"), &args, &salt, &30u64),
            Err(Ok(Error::InvalidInput))
        );

        let op_id = tl.schedule(&target_id, &Symbol::new(&env, "ping"), &args, &salt, &60u64);
        assert!(!tl.is_ready(&op_id));

        // Executing before ready_at fails
        assert!(matches!(
            tl.try_execute(&op_id),
            Err(Ok(Error::TimelockNotReady))
        ));

        // Advance ledger past ready_at (1000 + 60 = 1060)
        env.ledger().with_mut(|li| li.timestamp = 1_060);
        assert!(tl.is_ready(&op_id));

        tl.execute(&op_id);
        assert_eq!(target.value(), 77);
        assert!(!tl.is_ready(&op_id));

        // Replay fails
        assert!(matches!(
            tl.try_execute(&op_id),
            Err(Ok(Error::InvalidState))
        ));
    }

    #[test]
    fn cancel_aborts_operation() {
        let (env, _admin, tl, _target, target_id) = setup();
        let salt = BytesN::from_array(&env, &[2u8; 32]);
        let args: Vec<Val> = vec![
            &env,
            tl.address.clone().into_val(&env),
            88u32.into_val(&env),
        ];
        let op_id = tl.schedule(&target_id, &Symbol::new(&env, "ping"), &args, &salt, &60u64);
        tl.cancel(&op_id);

        env.ledger().with_mut(|li| li.timestamp = 2_000);
        assert!(matches!(
            tl.try_execute(&op_id),
            Err(Ok(Error::InvalidState))
        ));
    }

    #[test]
    fn unauthorized_schedule_rejected() {
        let env = Env::default();
        let tl_id = env.register(TimelockController, ());
        let tl = TimelockControllerClient::new(&env, &tl_id);
        let admin = Address::generate(&env);
        let target_id = env.register(Target, ());

        env.mock_all_auths();
        tl.initialize(&admin, &60u64);

        env.set_auths(&[]);
        let salt = BytesN::from_array(&env, &[3u8; 32]);
        let args: Vec<Val> = vec![&env];
        assert!(tl
            .try_schedule(
                &target_id,
                &Symbol::new(&env, "value"),
                &args,
                &salt,
                &60u64
            )
            .is_err());
    }
}
