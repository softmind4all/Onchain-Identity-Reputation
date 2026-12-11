//! # Timelock Controller Contract
//!
//! Queues privileged contract calls and releases them only after a fixed
//! on-chain delay. Deploy it, then make it the **admin** of the identity
//! contracts; every admin action then has to be scheduled publicly, wait out
//! the delay, and can be reviewed (or cancelled) before it executes.
//!
//! ## Why a contract, not account multisig
//!
//! Stellar enforces multisig on an *account*: 2-of-3 signatures, no delay.
//! Soroban additionally lets a **contract address** authorize calls: when this
//! contract invokes another contract directly, the host treats it as the
//! invoker and satisfies that target's `admin.require_auth()` for this
//! contract's address (see `maybe_check_invoker_contract_auth` in the host).
//! So once a target's admin is this contract's address:
//!
//! - `schedule` needs the configured admin (a 2-of-3 account) to authorize.
//! - `execute` is permissionless and happens only after `eta`.
//! - The delay is enforced by the contract, not by policy.
//!
//! ## Lifecycle
//!
//! ```text
//! schedule(target, function, args)      admin (2-of-3)        → op id
//!        │  eta = now + delay
//!        ├─ cancel(op_id)                admin                 → cancelled
//!        └─ execute(op_id)               anyone, after eta     → target called
//! ```
//!
//! ## Contributor Guide
//! - `initialize`   → set the admin and the delay (delay >= `MIN_DELAY`)
//! - `schedule`     → queue one call to `target.function(args)`
//! - `execute`      → permissionlessly run a queued call after its `eta`
//! - `cancel`       → admin cancels a queued call before execution
//! - `operation`    → inspect a queued call (target, eta, expiry, flags)
//! - `is_ready`     → true once `eta` has passed and the op can be executed
//! - `update_delay` → change the delay for *future* operations
//! - `transfer_admin` → rotate the scheduling admin
//!
//! ## Intentional limitations
//! - Changing the delay does not change already-queued operations: each
//!   operation stores the `eta` and `expires_at` computed at schedule time, so
//!   an admin cannot shorten the delay to accelerate a pending operation.
//! - `transfer_admin` is immediate, like the other contracts in this workspace.
//!   The admin already controls what is scheduled, so a delay here would not
//!   add a real constraint; the recovery story relies on the 2-of-3 account.
//! - A queued operation cannot target this contract itself (`schedule` always
//!   invokes a different contract), which keeps the delay non-bypassable.
//! - Arguments are opaque `Val`s: this contract cannot validate that they match
//!   `function`. A mismatched call fails at `execute` time and the operation is
//!   consumed only if the call succeeds (execution is atomic).

#![no_std]

// Test/derive tooling expands to `std` paths on native targets. The wasm
// contract build remains strictly no_std.
#[cfg(not(target_family = "wasm"))]
extern crate std;

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Env, Symbol, Val, Vec,
};

// ── TTL policy ───────────────────────────────────────────────────────────────
const TTL_THRESHOLD: u32 = 100;
const TTL_EXTEND_TO: u32 = 100_000;

// ── Delay policy ─────────────────────────────────────────────────────────────

/// Smallest delay this contract accepts, so a misconfiguration cannot turn the
/// timelock into a no-op. Production deployments should use 86400 (24 hours).
pub const MIN_DELAY: u64 = 3_600;

/// How long after `eta` a queued operation stays executable. Prevents an old,
/// forgotten operation from landing unexpectedly long after it was reviewed.
pub const GRACE_PERIOD: u64 = 14 * 24 * 60 * 60;

// ── Storage keys ─────────────────────────────────────────────────────────────

#[contracttype]
pub enum DataKey {
    Admin,
    Delay,
    OpCount,
    Operation(u64),
}

// ── Data types ───────────────────────────────────────────────────────────────

/// A single queued contract call.
#[contracttype]
#[derive(Clone)]
pub struct Operation {
    pub target: Address,
    pub function: Symbol,
    pub args: Vec<Val>,
    /// Earliest ledger timestamp at which `execute` may run.
    pub eta: u64,
    /// Ledger timestamp after which the operation is no longer executable.
    pub expires_at: u64,
    pub scheduled_at: u64,
    pub cancelled: bool,
    pub executed: bool,
}

// ── Contract ─────────────────────────────────────────────────────────────────

#[contract]
pub struct TimelockController;

#[contractimpl]
impl TimelockController {
    /// Initialize with the scheduling admin and the delay in seconds.
    ///
    /// `admin` is normally a 2-of-3 Stellar account; the network enforces its
    /// signature threshold. The admin must authorize initialization.
    pub fn initialize(env: Env, admin: Address, delay_seconds: u64) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            panic!("already initialized");
        }
        if delay_seconds < MIN_DELAY {
            panic!("delay below minimum");
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage()
            .instance()
            .set(&DataKey::Delay, &delay_seconds);
        env.storage().instance().set(&DataKey::OpCount, &0u64);
        bump_instance(&env);
    }

    /// Returns the scheduling admin.
    pub fn admin(env: Env) -> Address {
        read_admin(&env)
    }

    /// Returns the delay applied to newly scheduled operations, in seconds.
    pub fn delay(env: Env) -> u64 {
        read_delay(&env)
    }

    /// Queue `target.function(args)` for execution after the delay.
    ///
    /// Returns the operation id. Emits `scheduled` with `(id, target, eta)`.
    pub fn schedule(env: Env, target: Address, function: Symbol, args: Vec<Val>) -> u64 {
        let admin = read_admin(&env);
        admin.require_auth();

        if target == env.current_contract_address() {
            panic!("cannot target the timelock itself");
        }

        let now = env.ledger().timestamp();
        let delay = read_delay(&env);
        let eta = now
            .checked_add(delay)
            .unwrap_or_else(|| panic!("eta overflow"));
        let expires_at = eta
            .checked_add(GRACE_PERIOD)
            .unwrap_or_else(|| panic!("expiry overflow"));

        let id = read_op_count(&env);
        let op = Operation {
            target: target.clone(),
            function: function.clone(),
            args,
            eta,
            expires_at,
            scheduled_at: now,
            cancelled: false,
            executed: false,
        };
        let key = DataKey::Operation(id);
        env.storage().persistent().set(&key, &op);
        bump_persistent(&env, &key);

        env.storage().instance().set(&DataKey::OpCount, &(id + 1));
        bump_instance(&env);

        env.events()
            .publish((symbol_short!("scheduled"), id), (target, eta, expires_at));
        id
    }

    /// Cancel a queued operation before it executes. Admin only.
    pub fn cancel(env: Env, op_id: u64) {
        let admin = read_admin(&env);
        admin.require_auth();

        let key = DataKey::Operation(op_id);
        let mut op = read_operation(&env, &key);
        if op.executed {
            panic!("operation already executed");
        }
        if op.cancelled {
            panic!("operation already cancelled");
        }
        op.cancelled = true;
        env.storage().persistent().set(&key, &op);
        bump_persistent(&env, &key);
        bump_instance(&env);

        env.events()
            .publish((symbol_short!("cancelled"), op_id), ());
    }

    /// Execute a queued operation. Permissionless once `eta` has passed.
    ///
    /// The operation is marked executed before the external call. If the call
    /// panics the whole transaction (including that marker) rolls back, so a
    /// failed operation stays queued and can be retried or cancelled.
    pub fn execute(env: Env, op_id: u64) -> Val {
        let key = DataKey::Operation(op_id);
        let mut op = read_operation(&env, &key);

        if op.cancelled {
            panic!("operation cancelled");
        }
        if op.executed {
            panic!("operation already executed");
        }
        let now = env.ledger().timestamp();
        if now < op.eta {
            panic!("timelock still active");
        }
        if now > op.expires_at {
            panic!("operation expired");
        }

        op.executed = true;
        env.storage().persistent().set(&key, &op);
        bump_persistent(&env, &key);
        bump_instance(&env);

        // As the direct invoker, this contract authorizes as its own address, so
        // the target's `require_auth(admin = this contract)` succeeds.
        let result: Val = env.invoke_contract(&op.target, &op.function, op.args.clone());

        env.events()
            .publish((symbol_short!("executed"), op_id), (op.target,));
        result
    }

    /// Returns a queued operation, panicking if the id is unknown.
    pub fn operation(env: Env, op_id: u64) -> Operation {
        let key = DataKey::Operation(op_id);
        let op = read_operation(&env, &key);
        bump_persistent(&env, &key);
        op
    }

    /// Returns true when `execute(op_id)` would pass the time checks.
    pub fn is_ready(env: Env, op_id: u64) -> bool {
        let key = DataKey::Operation(op_id);
        let op = read_operation(&env, &key);
        let now = env.ledger().timestamp();
        !op.cancelled && !op.executed && now >= op.eta && now <= op.expires_at
    }

    /// Number of operations ever scheduled (also the next operation id).
    pub fn operation_count(env: Env) -> u64 {
        read_op_count(&env)
    }

    /// Change the delay for operations scheduled from now on. Admin only.
    ///
    /// Already-queued operations keep the `eta` they were given, so this cannot
    /// accelerate a pending operation.
    pub fn update_delay(env: Env, new_delay_seconds: u64) {
        let admin = read_admin(&env);
        admin.require_auth();
        if new_delay_seconds < MIN_DELAY {
            panic!("delay below minimum");
        }
        env.storage()
            .instance()
            .set(&DataKey::Delay, &new_delay_seconds);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("delayupd"),), (new_delay_seconds,));
    }

    /// Rotate the scheduling admin. Current admin must authorize.
    pub fn transfer_admin(env: Env, new_admin: Address) {
        let admin = read_admin(&env);
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        bump_instance(&env);
        env.events()
            .publish((symbol_short!("setadmin"),), (new_admin,));
    }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

fn read_admin(env: &Env) -> Address {
    match env.storage().instance().get(&DataKey::Admin) {
        Some(admin) => admin,
        None => panic!("not initialized"),
    }
}

fn read_delay(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::Delay)
        .unwrap_or(MIN_DELAY)
}

fn read_op_count(env: &Env) -> u64 {
    env.storage().instance().get(&DataKey::OpCount).unwrap_or(0)
}

fn read_operation(env: &Env, key: &DataKey) -> Operation {
    match env.storage().persistent().get(key) {
        Some(op) => op,
        None => panic!("operation not found"),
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
    use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
    use soroban_sdk::{contract, contractimpl, IntoVal, TryFromVal};

    // A minimal target that requires its stored admin to authorize `ping`,
    // which is exactly the surface the live identity contracts expose.
    #[contract]
    pub struct MockAdminTarget;

    #[contracttype]
    enum TargetKey {
        Admin,
        Pings,
    }

    #[contractimpl]
    impl MockAdminTarget {
        pub fn initialize(env: Env, admin: Address) {
            env.storage().instance().set(&TargetKey::Admin, &admin);
            env.storage().instance().set(&TargetKey::Pings, &0u32);
        }

        pub fn ping(env: Env, value: u32) -> u32 {
            let admin: Address = env.storage().instance().get(&TargetKey::Admin).unwrap();
            admin.require_auth();
            let pings: u32 = env.storage().instance().get(&TargetKey::Pings).unwrap_or(0);
            env.storage()
                .instance()
                .set(&TargetKey::Pings, &(pings + 1));
            value
        }

        pub fn pings(env: Env) -> u32 {
            env.storage().instance().get(&TargetKey::Pings).unwrap_or(0)
        }
    }

    struct World {
        env: Env,
        timelock: TimelockControllerClient<'static>,
        timelock_id: Address,
        target: MockAdminTargetClient<'static>,
        admin: Address,
    }

    fn setup() -> World {
        let env = Env::default();
        env.ledger().set_timestamp(1_000_000);
        let admin = Address::generate(&env);

        let timelock_id = env.register_contract(None, TimelockController);
        let timelock = TimelockControllerClient::new(&env, &timelock_id);

        let target_id = env.register_contract(None, MockAdminTarget);
        let target = MockAdminTargetClient::new(&env, &target_id);

        env.mock_all_auths();
        timelock.initialize(&admin, &MIN_DELAY);
        // The timelock contract address is the target's admin.
        target.initialize(&timelock_id);

        World {
            env,
            timelock,
            timelock_id,
            target,
            admin,
        }
    }

    fn schedule_ping(world: &World, value: u32) -> u64 {
        let function = Symbol::new(&world.env, "ping");
        let args: Vec<Val> = soroban_sdk::vec![&world.env, value.into_val(&world.env)];
        world
            .timelock
            .schedule(&world.target.address, &function, &args)
    }

    #[test]
    fn initialize_records_admin_and_delay() {
        let world = setup();
        assert_eq!(world.timelock.admin(), world.admin);
        assert_eq!(world.timelock.delay(), MIN_DELAY);
    }

    #[test]
    #[should_panic(expected = "delay below minimum")]
    fn initialize_rejects_short_delay() {
        let env = Env::default();
        env.mock_all_auths();
        let id = env.register_contract(None, TimelockController);
        let client = TimelockControllerClient::new(&env, &id);
        client.initialize(&Address::generate(&env), &(MIN_DELAY - 1));
    }

    #[test]
    #[should_panic(expected = "already initialized")]
    fn double_initialize_fails() {
        let world = setup();
        world
            .timelock
            .initialize(&Address::generate(&world.env), &MIN_DELAY);
    }

    #[test]
    fn schedule_sets_eta_and_expiry() {
        let world = setup();
        let id = schedule_ping(&world, 7);
        let op = world.timelock.operation(&id);
        assert_eq!(op.eta, 1_000_000 + MIN_DELAY);
        assert_eq!(op.expires_at, op.eta + GRACE_PERIOD);
        assert!(!op.cancelled && !op.executed);
        assert!(!world.timelock.is_ready(&id));
        assert_eq!(world.timelock.operation_count(), 1);
    }

    #[test]
    fn execute_before_eta_fails() {
        let world = setup();
        let id = schedule_ping(&world, 7);
        world.env.ledger().set_timestamp(1_000_000 + MIN_DELAY - 1);
        assert!(world.timelock.try_execute(&id).is_err());
        assert!(!world.timelock.is_ready(&id));
    }

    #[test]
    fn execute_after_eta_calls_target_as_admin() {
        let world = setup();
        let id = schedule_ping(&world, 7);

        // Schedule the operation as the admin, but do not mock auth for the
        // execution: the target's admin is the timelock contract address, so
        // the host must authorize it through the invocation stack.
        world.env.mock_auths(&[]);
        world.env.ledger().set_timestamp(1_000_000 + MIN_DELAY);

        assert!(world.timelock.is_ready(&id));
        let result: Val = world.timelock.execute(&id);
        assert_eq!(u32::try_from_val(&world.env, &result).unwrap(), 7);

        assert_eq!(world.target.pings(), 1);
        assert!(world.timelock.operation(&id).executed);
        assert!(!world.timelock.is_ready(&id));
    }

    #[test]
    fn executing_twice_fails() {
        let world = setup();
        let id = schedule_ping(&world, 7);
        world.env.ledger().set_timestamp(1_000_000 + MIN_DELAY);
        world.timelock.execute(&id);
        assert!(world.timelock.try_execute(&id).is_err());
    }

    #[test]
    fn cancelled_operation_cannot_execute() {
        let world = setup();
        let id = schedule_ping(&world, 7);
        world.timelock.cancel(&id);
        assert!(world.timelock.operation(&id).cancelled);
        world.env.ledger().set_timestamp(1_000_000 + MIN_DELAY);
        assert!(world.timelock.try_execute(&id).is_err());
        assert_eq!(world.target.pings(), 0);
    }

    #[test]
    fn expired_operation_cannot_execute() {
        let world = setup();
        let id = schedule_ping(&world, 7);
        world
            .env
            .ledger()
            .set_timestamp(1_000_000 + MIN_DELAY + GRACE_PERIOD + 1);
        assert!(!world.timelock.is_ready(&id));
        assert!(world.timelock.try_execute(&id).is_err());
    }

    #[test]
    #[should_panic(expected = "cannot target the timelock itself")]
    fn schedule_cannot_target_self() {
        let world = setup();
        let function = Symbol::new(&world.env, "update_delay");
        let args: Vec<Val> = soroban_sdk::vec![&world.env, MIN_DELAY.into_val(&world.env)];
        world
            .timelock
            .schedule(&world.timelock_id, &function, &args);
    }

    #[test]
    fn unauthorized_schedule_is_rejected() {
        let world = setup();
        world.env.mock_auths(&[]);
        let function = Symbol::new(&world.env, "ping");
        let args: Vec<Val> = soroban_sdk::vec![&world.env, 1u32.into_val(&world.env)];
        assert!(world
            .timelock
            .try_schedule(&world.target.address, &function, &args)
            .is_err());
    }

    #[test]
    fn update_delay_applies_only_to_new_operations() {
        let world = setup();
        let first = schedule_ping(&world, 1);
        let first_eta = world.timelock.operation(&first).eta;

        world.timelock.update_delay(&(MIN_DELAY * 2));
        assert_eq!(world.timelock.delay(), MIN_DELAY * 2);

        let second = schedule_ping(&world, 2);
        assert_eq!(
            world.timelock.operation(&second).eta,
            1_000_000 + MIN_DELAY * 2
        );
        // The already-queued operation keeps its original eta.
        assert_eq!(world.timelock.operation(&first).eta, first_eta);
    }

    #[test]
    fn schedule_requires_exact_admin_authorization() {
        let world = setup();
        world.env.mock_all_auths();

        let function = Symbol::new(&world.env, "ping");
        let args: Vec<Val> = soroban_sdk::vec![&world.env, 9u32.into_val(&world.env)];

        // Only authorize `schedule` from the configured admin.
        world.env.mock_auths(&[MockAuth {
            address: &world.admin,
            invoke: &MockAuthInvoke {
                contract: &world.timelock_id,
                fn_name: "schedule",
                args: (world.target.address.clone(), function.clone(), args.clone())
                    .into_val(&world.env),
                sub_invokes: &[],
            },
        }]);

        let id = world
            .timelock
            .schedule(&world.target.address, &function, &args);
        assert_eq!(world.timelock.operation(&id).target, world.target.address);
    }

    #[test]
    fn transfer_admin_rotates_control() {
        let world = setup();
        let next = Address::generate(&world.env);
        world.timelock.transfer_admin(&next);
        assert_eq!(world.timelock.admin(), next);
    }
}
