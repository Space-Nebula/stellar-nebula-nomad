//! Feature flags for gradual rollouts, A/B experiments, and emergency kill-switches (#723).
//!
//! This module provides on-chain feature flag storage and deterministic evaluation for
//! Stellar Nebula Nomad:
//!
//! - **Gradual percentage rollouts** — deterministic SHA-256 hash bucketing in basis points
//!   (`0..=10_000`, where `100` bps = `1.00%`).
//! - **A/B experiment variants** — weighted multi-variant bucketing using an independent hash
//!   domain so small rollout percentages still split evenly across variants.
//! - **User targeting** — explicit per-flag denylist and allowlist overrides.
//! - **Scheduled windows** — optional `start_time` and `end_time` ledger timestamp bounds.
//! - **Emergency shutoffs** — per-flag kill-switch and global kill-switch callable by either
//!   the admin or delegated emergency operators; restoring requires the admin.
//! - **Audit log** — sequential on-chain audit records and Soroban events for every change.
//!
//! ## Evaluation Precedence
//!
//! 1. Global kill-switch active → disabled (`EvalReason::GlobalKillSwitch`)
//! 2. Flag missing → disabled (`EvalReason::FlagNotFound`)
//! 3. Flag status `Killed` / `Disabled` / `Archived` → disabled
//! 4. Subject on denylist → disabled (`EvalReason::Denylisted`)
//! 5. Subject on allowlist → enabled (`EvalReason::Allowlisted`)
//! 6. Ledger timestamp outside `[start_time, end_time]` → disabled (`EvalReason::OutsideSchedule`)
//! 7. `bucket_bps < rollout_bps` → enabled (`EvalReason::RolloutIncluded`), else disabled

use soroban_sdk::{
    contracterror, contracttype, symbol_short, xdr::ToXdr, Address, Bytes, Env, Symbol, Vec,
};

use crate::error_standard::{ErrorDescriptor, ErrorKind, StandardContractError};

// ─── Constants ───────────────────────────────────────────────────────────────

/// 100.00% expressed in basis points.
pub const MAX_ROLLOUT_BPS: u32 = 10_000;
/// Maximum number of A/B variants allowed on a single flag.
pub const MAX_VARIANTS: u32 = 8;
/// Maximum number of flags registered in the index.
pub const MAX_FLAGS: u32 = 128;
/// Maximum number of delegated emergency operators.
pub const MAX_OPERATORS: u32 = 16;

// ─── Storage Keys ────────────────────────────────────────────────────────────

/// Module-prefixed storage keys for the feature-flag subsystem.
#[derive(Clone)]
#[contracttype]
pub enum FeatureFlagKey {
    /// Primary administrator address (instance storage).
    FfAdmin,
    /// Delegated operators permitted to trigger kill-switches and rollout ramps.
    FfOperators,
    /// Global emergency kill-switch boolean (instance storage).
    FfGlobalKillSwitch,
    /// Individual [`FeatureFlag`] configuration keyed by flag symbol (persistent).
    FfFlag(Symbol),
    /// Index of all registered flag keys (instance storage).
    FfFlagIndex,
    /// Per-(flag, address) explicit allowlist entry (persistent).
    FfAllowlist(Symbol, Address),
    /// Per-(flag, address) explicit denylist entry (persistent).
    FfDenylist(Symbol, Address),
    /// Monotonic audit log sequence counter (instance storage).
    FfAuditCounter,
    /// Individual [`FlagAuditEntry`] by sequence ID (persistent).
    FfAuditEntry(u64),
}

// ─── Errors ──────────────────────────────────────────────────────────────────

/// Errors returned by feature-flag administration functions.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FeatureFlagError {
    /// Feature-flag module has not been initialized yet.
    NotInitialized = 1,
    /// Feature-flag module has already been initialized.
    AlreadyInitialized = 2,
    /// Caller lacks required admin or operator authorization.
    Unauthorized = 3,
    /// Requested feature flag does not exist.
    FlagNotFound = 4,
    /// A flag with the specified key already exists.
    FlagAlreadyExists = 5,
    /// Rollout basis points exceed [`MAX_ROLLOUT_BPS`] (`10_000`).
    InvalidRolloutBps = 6,
    /// Configured variant weights do not sum to [`MAX_ROLLOUT_BPS`] or contain a zero weight.
    InvalidVariantWeights = 7,
    /// Number of variants exceeds [`MAX_VARIANTS`].
    TooManyVariants = 8,
    /// Two variants in the same flag share the same symbol name.
    DuplicateVariant = 9,
    /// Schedule window is invalid (`end_time > 0 && end_time <= start_time`).
    InvalidSchedule = 10,
    /// Archived flags are immutable and cannot be modified.
    FlagArchived = 11,
    /// Flag registry has reached [`MAX_FLAGS`].
    MaxFlagsReached = 12,
    /// Operator registry has reached [`MAX_OPERATORS`].
    TooManyOperators = 13,
}

impl StandardContractError for FeatureFlagError {
    fn descriptor(self) -> ErrorDescriptor {
        let (kind, retryable) = match self {
            Self::NotInitialized
            | Self::AlreadyInitialized
            | Self::FlagAlreadyExists
            | Self::FlagArchived => (ErrorKind::Conflict, false),
            Self::Unauthorized => (ErrorKind::Authorization, false),
            Self::FlagNotFound => (ErrorKind::NotFound, false),
            Self::InvalidRolloutBps
            | Self::InvalidVariantWeights
            | Self::TooManyVariants
            | Self::DuplicateVariant
            | Self::InvalidSchedule => (ErrorKind::Validation, false),
            Self::MaxFlagsReached | Self::TooManyOperators => (ErrorKind::ResourceLimit, false),
        };
        ErrorDescriptor {
            module: "feature_flags",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Data Types ──────────────────────────────────────────────────────────────

/// Lifecycle status of a feature flag.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[contracttype]
pub enum FlagStatus {
    /// Flag is intentionally turned off.
    Disabled = 0,
    /// Flag is active and evaluated against targeting and rollout rules.
    Active = 1,
    /// Flag was shut off via emergency kill-switch; requires admin restore.
    Killed = 2,
    /// Flag is permanently retired and read-only.
    Archived = 3,
}

/// Explanation for the outcome of [`evaluate_flag`].
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[contracttype]
pub enum EvalReason {
    /// Disabled because the global emergency kill-switch is active.
    GlobalKillSwitch = 0,
    /// Disabled because the flag's individual kill-switch is active.
    FlagKilled = 1,
    /// Disabled because the flag status is [`FlagStatus::Disabled`].
    FlagDisabled = 2,
    /// Disabled because the flag status is [`FlagStatus::Archived`].
    FlagArchived = 3,
    /// Disabled because no flag is registered under the requested key.
    FlagNotFound = 4,
    /// Disabled because the subject is on the flag's explicit denylist.
    Denylisted = 5,
    /// Enabled because the subject is on the flag's explicit allowlist.
    Allowlisted = 6,
    /// Disabled because the current ledger timestamp is outside the active window.
    OutsideSchedule = 7,
    /// Enabled because the subject's deterministic hash bucket is below `rollout_bps`.
    RolloutIncluded = 8,
    /// Disabled because the subject's deterministic hash bucket is at or above `rollout_bps`.
    RolloutExcluded = 9,
}

/// Weighted variant definition for A/B experiments.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct FlagVariant {
    /// Variant identifier (e.g. `control`, `variant_a`, `variant_b`).
    pub name: Symbol,
    /// Allocation weight in basis points; all variants must sum to `10_000`.
    pub weight_bps: u32,
}

/// Full on-chain configuration of a single feature flag.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct FeatureFlag {
    /// Unique identifier for the flag.
    pub key: Symbol,
    /// Current lifecycle status.
    pub status: FlagStatus,
    /// Percentage rollout in basis points (`0..=10_000`).
    pub rollout_bps: u32,
    /// Hash salt used for deterministic bucketing (increment to re-bucket users).
    pub salt: u64,
    /// Optional earliest ledger timestamp (seconds) when rollout applies (`0` = immediate).
    pub start_time: u64,
    /// Optional exclusive end ledger timestamp (seconds) (`0` = no expiry).
    pub end_time: u64,
    /// Fallback variant returned when the flag evaluates to disabled.
    pub default_variant: Symbol,
    /// Optional A/B experiment variants; empty means a simple boolean flag.
    pub variants: Vec<FlagVariant>,
    /// Monotonic configuration version incremented on every change.
    pub version: u32,
    /// Ledger timestamp of the most recent update.
    pub updated_at: u64,
}

/// Deterministic evaluation result for a `(flag, subject)` pair.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct FlagEvaluation {
    /// Whether the feature is enabled for the evaluated subject.
    pub enabled: bool,
    /// Assigned variant (`on` / experiment variant when enabled; `default_variant` when disabled).
    pub variant: Symbol,
    /// Deterministic rollout bucket in `0..10_000`.
    pub bucket_bps: u32,
    /// Rule that produced this decision.
    pub reason: EvalReason,
    /// Flag version observed during evaluation (`0` if not found).
    pub flag_version: u32,
}

/// Immutable audit record emitted for every administrative change.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct FlagAuditEntry {
    /// Sequential audit entry ID (1-indexed).
    pub id: u64,
    /// Affected flag key (`global` for global kill-switch events).
    pub flag_key: Symbol,
    /// Admin or operator address that performed the action.
    pub actor: Address,
    /// Short action tag (`create`, `update`, `rollout`, `kill`, `restore`, `gkill`, `archive`).
    pub action: Symbol,
    /// Flag rollout basis points after the change (`0` for global actions).
    pub rollout_bps: u32,
    /// Flag status after the change.
    pub status: FlagStatus,
    /// Ledger timestamp when the action occurred.
    pub timestamp: u64,
}

// ─── Internal Helpers ────────────────────────────────────────────────────────

fn load_admin(env: &Env) -> Result<Address, FeatureFlagError> {
    env.storage()
        .instance()
        .get(&FeatureFlagKey::FfAdmin)
        .ok_or(FeatureFlagError::NotInitialized)
}

fn require_admin(env: &Env, caller: &Address) -> Result<(), FeatureFlagError> {
    let admin = load_admin(env)?;
    if *caller != admin {
        return Err(FeatureFlagError::Unauthorized);
    }
    caller.require_auth();
    Ok(())
}

fn load_operators(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&FeatureFlagKey::FfOperators)
        .unwrap_or_else(|| Vec::new(env))
}

fn require_admin_or_operator(env: &Env, caller: &Address) -> Result<(), FeatureFlagError> {
    let admin = load_admin(env)?;
    if *caller == admin || is_operator(env, caller) {
        caller.require_auth();
        return Ok(());
    }
    Err(FeatureFlagError::Unauthorized)
}

fn validate_schedule(
    rollout_bps: u32,
    start_time: u64,
    end_time: u64,
) -> Result<(), FeatureFlagError> {
    if rollout_bps > MAX_ROLLOUT_BPS {
        return Err(FeatureFlagError::InvalidRolloutBps);
    }
    if end_time > 0 && end_time <= start_time {
        return Err(FeatureFlagError::InvalidSchedule);
    }
    Ok(())
}

fn validate_variants(variants: &Vec<FlagVariant>) -> Result<(), FeatureFlagError> {
    let count = variants.len();
    if count == 0 {
        return Ok(());
    }
    if count > MAX_VARIANTS {
        return Err(FeatureFlagError::TooManyVariants);
    }
    let mut sum: u32 = 0;
    for i in 0..count {
        let Some(v) = variants.get(i) else {
            return Err(FeatureFlagError::InvalidVariantWeights);
        };
        if v.weight_bps == 0 {
            return Err(FeatureFlagError::InvalidVariantWeights);
        }
        for j in (i + 1)..count {
            if let Some(other) = variants.get(j) {
                if other.name == v.name {
                    return Err(FeatureFlagError::DuplicateVariant);
                }
            }
        }
        sum = sum
            .checked_add(v.weight_bps)
            .ok_or(FeatureFlagError::InvalidVariantWeights)?;
    }
    if sum != MAX_ROLLOUT_BPS {
        return Err(FeatureFlagError::InvalidVariantWeights);
    }
    Ok(())
}

fn record_audit(
    env: &Env,
    flag_key: Symbol,
    actor: Address,
    action: Symbol,
    rollout_bps: u32,
    status: FlagStatus,
) {
    let next_id: u64 = env
        .storage()
        .instance()
        .get(&FeatureFlagKey::FfAuditCounter)
        .unwrap_or(0u64)
        .saturating_add(1);
    let entry = FlagAuditEntry {
        id: next_id,
        flag_key: flag_key.clone(),
        actor: actor.clone(),
        action: action.clone(),
        rollout_bps,
        status,
        timestamp: env.ledger().timestamp(),
    };
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfAuditCounter, &next_id);
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfAuditEntry(next_id), &entry);
    env.events().publish(
        (symbol_short!("fflag"), action),
        (flag_key, actor, rollout_bps, status),
    );
}

fn bucket_bps(env: &Env, key: &Symbol, salt: u64, subject: &Address, tag: &[u8; 4]) -> u32 {
    let mut buf = Bytes::new(env);
    buf.extend_from_array(tag);
    buf.append(&key.clone().to_xdr(env));
    buf.extend_from_array(&salt.to_be_bytes());
    buf.append(&subject.clone().to_xdr(env));
    let digest = env.crypto().sha256(&buf).to_array();
    let head = [digest[0], digest[1], digest[2], digest[3]];
    let raw = u32::from_be_bytes(head);
    raw % MAX_ROLLOUT_BPS
}

fn select_variant(env: &Env, flag: &FeatureFlag, subject: &Address) -> Symbol {
    if flag.variants.len() == 0 {
        return symbol_short!("on");
    }
    let variant_bucket = bucket_bps(env, &flag.key, flag.salt, subject, b"var1");
    let mut cumulative: u32 = 0;
    for i in 0..flag.variants.len() {
        if let Some(v) = flag.variants.get(i) {
            cumulative = cumulative.saturating_add(v.weight_bps);
            if variant_bucket < cumulative {
                return v.name;
            }
        }
    }
    flag.default_variant.clone()
}

// ─── Administration API ──────────────────────────────────────────────────────

/// Initialize the feature-flag subsystem with a primary `admin`.
///
/// Must be called exactly once before creating or toggling flags.
pub fn initialize(env: &Env, admin: Address) -> Result<(), FeatureFlagError> {
    if env.storage().instance().has(&FeatureFlagKey::FfAdmin) {
        return Err(FeatureFlagError::AlreadyInitialized);
    }
    admin.require_auth();
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfAdmin, &admin);
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfGlobalKillSwitch, &false);
    let empty_ops: Vec<Address> = Vec::new(env);
    let empty_index: Vec<Symbol> = Vec::new(env);
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfOperators, &empty_ops);
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfFlagIndex, &empty_index);
    let topic = (symbol_short!("fflag"), symbol_short!("init"));
    env.events().publish(topic, admin);
    Ok(())
}

/// Return the current primary admin address.
pub fn get_admin(env: &Env) -> Result<Address, FeatureFlagError> {
    load_admin(env)
}

/// Transfer primary admin authority to `new_admin`.
pub fn transfer_admin(
    env: &Env,
    current_admin: Address,
    new_admin: Address,
) -> Result<(), FeatureFlagError> {
    require_admin(env, &current_admin)?;
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfAdmin, &new_admin);
    env.events().publish(
        (symbol_short!("fflag"), symbol_short!("admin")),
        (current_admin, new_admin),
    );
    Ok(())
}

/// Grant emergency operator privileges to `operator`.
///
/// Operators may adjust rollout percentages, manage targeting lists, and trigger
/// per-flag or global kill-switches, while only the primary admin may restore
/// killed flags or archive flags.
pub fn add_operator(env: &Env, admin: Address, operator: Address) -> Result<(), FeatureFlagError> {
    require_admin(env, &admin)?;
    let mut ops = load_operators(env);
    for i in 0..ops.len() {
        if ops.get(i) == Some(operator.clone()) {
            return Ok(());
        }
    }
    if ops.len() >= MAX_OPERATORS {
        return Err(FeatureFlagError::TooManyOperators);
    }
    ops.push_back(operator.clone());
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfOperators, &ops);
    let topic = (symbol_short!("fflag"), symbol_short!("op_add"));
    env.events().publish(topic, operator);
    Ok(())
}

/// Revoke emergency operator privileges from `operator`.
pub fn remove_operator(
    env: &Env,
    admin: Address,
    operator: Address,
) -> Result<(), FeatureFlagError> {
    require_admin(env, &admin)?;
    let ops = load_operators(env);
    let mut next = Vec::new(env);
    for i in 0..ops.len() {
        if let Some(existing) = ops.get(i) {
            if existing != operator {
                next.push_back(existing);
            }
        }
    }
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfOperators, &next);
    let topic = (symbol_short!("fflag"), symbol_short!("op_del"));
    env.events().publish(topic, operator);
    Ok(())
}

/// Return `true` when `caller` is a registered emergency operator.
pub fn is_operator(env: &Env, caller: &Address) -> bool {
    let ops = load_operators(env);
    for i in 0..ops.len() {
        if ops.get(i).as_ref() == Some(caller) {
            return true;
        }
    }
    false
}

/// Create a new feature flag in [`FlagStatus::Active`] (when `rollout_bps > 0`) or
/// [`FlagStatus::Disabled`] (when `rollout_bps == 0`) state.
#[allow(clippy::too_many_arguments)]
pub fn create_flag(
    env: &Env,
    admin: Address,
    key: Symbol,
    rollout_bps: u32,
    salt: u64,
    start_time: u64,
    end_time: u64,
    default_variant: Symbol,
    variants: Vec<FlagVariant>,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin(env, &admin)?;
    if env
        .storage()
        .persistent()
        .has(&FeatureFlagKey::FfFlag(key.clone()))
    {
        return Err(FeatureFlagError::FlagAlreadyExists);
    }
    validate_schedule(rollout_bps, start_time, end_time)?;
    validate_variants(&variants)?;

    let mut index: Vec<Symbol> = env
        .storage()
        .instance()
        .get(&FeatureFlagKey::FfFlagIndex)
        .unwrap_or_else(|| Vec::new(env));
    if index.len() >= MAX_FLAGS {
        return Err(FeatureFlagError::MaxFlagsReached);
    }

    let status = if rollout_bps > 0 {
        FlagStatus::Active
    } else {
        FlagStatus::Disabled
    };
    let flag = FeatureFlag {
        key: key.clone(),
        status,
        rollout_bps,
        salt,
        start_time,
        end_time,
        default_variant,
        variants,
        version: 1,
        updated_at: env.ledger().timestamp(),
    };
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &flag);
    index.push_back(key.clone());
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfFlagIndex, &index);
    record_audit(
        env,
        key,
        admin,
        symbol_short!("create"),
        rollout_bps,
        status,
    );
    Ok(flag)
}

/// Update an existing feature flag's full configuration.
///
/// Only the primary admin may call this function. Archived flags cannot be modified.
#[allow(clippy::too_many_arguments)]
pub fn update_flag(
    env: &Env,
    admin: Address,
    key: Symbol,
    status: FlagStatus,
    rollout_bps: u32,
    salt: u64,
    start_time: u64,
    end_time: u64,
    default_variant: Symbol,
    variants: Vec<FlagVariant>,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin(env, &admin)?;
    let existing: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if existing.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    validate_schedule(rollout_bps, start_time, end_time)?;
    validate_variants(&variants)?;

    let updated = FeatureFlag {
        key: key.clone(),
        status,
        rollout_bps,
        salt,
        start_time,
        end_time,
        default_variant,
        variants,
        version: existing.version.saturating_add(1),
        updated_at: env.ledger().timestamp(),
    };
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &updated);
    record_audit(
        env,
        key,
        admin,
        symbol_short!("update"),
        rollout_bps,
        status,
    );
    Ok(updated)
}

/// Adjust a flag's rollout percentage in basis points (`0..=10_000`).
///
/// Callable by the admin or an operator on non-killed, non-archived flags.
pub fn set_rollout_bps(
    env: &Env,
    caller: Address,
    key: Symbol,
    rollout_bps: u32,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin_or_operator(env, &caller)?;
    if rollout_bps > MAX_ROLLOUT_BPS {
        return Err(FeatureFlagError::InvalidRolloutBps);
    }
    let mut flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if flag.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    if flag.status == FlagStatus::Killed {
        return Err(FeatureFlagError::Unauthorized);
    }
    flag.rollout_bps = rollout_bps;
    flag.status = if rollout_bps > 0 {
        FlagStatus::Active
    } else {
        FlagStatus::Disabled
    };
    flag.version = flag.version.saturating_add(1);
    flag.updated_at = env.ledger().timestamp();
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &flag);
    record_audit(
        env,
        key,
        caller,
        symbol_short!("rollout"),
        rollout_bps,
        flag.status,
    );
    Ok(flag)
}

/// Convenience wrapper to set rollout percentage in whole percent (`0..=100`).
pub fn set_rollout_percent(
    env: &Env,
    caller: Address,
    key: Symbol,
    percent: u32,
) -> Result<FeatureFlag, FeatureFlagError> {
    if percent > 100 {
        return Err(FeatureFlagError::InvalidRolloutBps);
    }
    let bps = percent.saturating_mul(100);
    set_rollout_bps(env, caller, key, bps)
}

/// Trigger the emergency kill-switch for a single flag.
///
/// Immediately zeroes rollout, sets status to [`FlagStatus::Killed`], and emits an audit event.
/// Callable by either the primary admin or any registered emergency operator.
pub fn trigger_kill_switch(
    env: &Env,
    caller: Address,
    key: Symbol,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin_or_operator(env, &caller)?;
    let mut flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if flag.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    flag.status = FlagStatus::Killed;
    flag.rollout_bps = 0;
    flag.version = flag.version.saturating_add(1);
    flag.updated_at = env.ledger().timestamp();
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &flag);
    record_audit(
        env,
        key,
        caller,
        symbol_short!("kill"),
        0,
        FlagStatus::Killed,
    );
    Ok(flag)
}

/// Restore a killed or disabled flag to [`FlagStatus::Active`] with `rollout_bps`.
///
/// Restricted strictly to the primary admin so operators cannot unilaterally undo a kill-switch.
pub fn restore_flag(
    env: &Env,
    admin: Address,
    key: Symbol,
    rollout_bps: u32,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin(env, &admin)?;
    if rollout_bps > MAX_ROLLOUT_BPS {
        return Err(FeatureFlagError::InvalidRolloutBps);
    }
    let mut flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if flag.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    flag.status = FlagStatus::Active;
    flag.rollout_bps = rollout_bps;
    flag.version = flag.version.saturating_add(1);
    flag.updated_at = env.ledger().timestamp();
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &flag);
    record_audit(
        env,
        key,
        admin,
        symbol_short!("restore"),
        rollout_bps,
        FlagStatus::Active,
    );
    Ok(flag)
}

/// Toggle the global emergency kill-switch across all feature flags.
///
/// Any operator or admin may **enable** (`active = true`) the global kill-switch immediately;
/// only the primary admin may **clear** (`active = false`) it.
pub fn set_global_kill_switch(
    env: &Env,
    caller: Address,
    active: bool,
) -> Result<(), FeatureFlagError> {
    if active {
        require_admin_or_operator(env, &caller)?;
    } else {
        require_admin(env, &caller)?;
    }
    env.storage()
        .instance()
        .set(&FeatureFlagKey::FfGlobalKillSwitch, &active);
    let status = if active {
        FlagStatus::Killed
    } else {
        FlagStatus::Active
    };
    record_audit(
        env,
        symbol_short!("global"),
        caller,
        symbol_short!("gkill"),
        0,
        status,
    );
    Ok(())
}

/// Return `true` when the global emergency kill-switch is currently engaged.
pub fn is_global_kill_switch_active(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&FeatureFlagKey::FfGlobalKillSwitch)
        .unwrap_or(false)
}

/// Permanently archive a flag so it always evaluates disabled and cannot be modified.
pub fn archive_flag(
    env: &Env,
    admin: Address,
    key: Symbol,
) -> Result<FeatureFlag, FeatureFlagError> {
    require_admin(env, &admin)?;
    let mut flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    flag.status = FlagStatus::Archived;
    flag.rollout_bps = 0;
    flag.version = flag.version.saturating_add(1);
    flag.updated_at = env.ledger().timestamp();
    env.storage()
        .persistent()
        .set(&FeatureFlagKey::FfFlag(key.clone()), &flag);
    record_audit(
        env,
        key,
        admin,
        symbol_short!("archive"),
        0,
        FlagStatus::Archived,
    );
    Ok(flag)
}

/// Add or remove `target` from a flag's explicit allowlist.
pub fn set_allowlist(
    env: &Env,
    caller: Address,
    key: Symbol,
    target: Address,
    allowed: bool,
) -> Result<(), FeatureFlagError> {
    require_admin_or_operator(env, &caller)?;
    let flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if flag.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    let storage_key = FeatureFlagKey::FfAllowlist(key.clone(), target.clone());
    if allowed {
        env.storage().persistent().set(&storage_key, &true);
    } else {
        env.storage().persistent().remove(&storage_key);
    }
    env.events().publish(
        (symbol_short!("fflag"), symbol_short!("allow")),
        (key, target, allowed),
    );
    Ok(())
}

/// Add or remove `target` from a flag's explicit denylist (takes precedence over allowlist).
pub fn set_denylist(
    env: &Env,
    caller: Address,
    key: Symbol,
    target: Address,
    denied: bool,
) -> Result<(), FeatureFlagError> {
    require_admin_or_operator(env, &caller)?;
    let flag: FeatureFlag = env
        .storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
        .ok_or(FeatureFlagError::FlagNotFound)?;
    if flag.status == FlagStatus::Archived {
        return Err(FeatureFlagError::FlagArchived);
    }
    let storage_key = FeatureFlagKey::FfDenylist(key.clone(), target.clone());
    if denied {
        env.storage().persistent().set(&storage_key, &true);
    } else {
        env.storage().persistent().remove(&storage_key);
    }
    env.events().publish(
        (symbol_short!("fflag"), symbol_short!("deny")),
        (key, target, denied),
    );
    Ok(())
}

// ─── Query & Evaluation API ──────────────────────────────────────────────────

/// Check whether `target` is on the flag's allowlist.
pub fn is_allowlisted(env: &Env, key: &Symbol, target: &Address) -> bool {
    env.storage()
        .persistent()
        .get(&FeatureFlagKey::FfAllowlist(key.clone(), target.clone()))
        .unwrap_or(false)
}

/// Check whether `target` is on the flag's denylist.
pub fn is_denylisted(env: &Env, key: &Symbol, target: &Address) -> bool {
    env.storage()
        .persistent()
        .get(&FeatureFlagKey::FfDenylist(key.clone(), target.clone()))
        .unwrap_or(false)
}

/// Retrieve a flag's stored configuration, if it exists.
pub fn get_flag(env: &Env, key: &Symbol) -> Option<FeatureFlag> {
    env.storage()
        .persistent()
        .get(&FeatureFlagKey::FfFlag(key.clone()))
}

/// List all registered feature flag keys.
pub fn list_flags(env: &Env) -> Vec<Symbol> {
    env.storage()
        .instance()
        .get(&FeatureFlagKey::FfFlagIndex)
        .unwrap_or_else(|| Vec::new(env))
}

/// Retrieve an immutable audit entry by 1-indexed sequence ID.
pub fn get_audit_entry(env: &Env, id: u64) -> Option<FlagAuditEntry> {
    env.storage()
        .persistent()
        .get(&FeatureFlagKey::FfAuditEntry(id))
}

/// Return the total number of recorded feature-flag audit entries.
pub fn get_audit_count(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&FeatureFlagKey::FfAuditCounter)
        .unwrap_or(0)
}

/// Compute the deterministic rollout bucket (`0..10_000`) for `(key, salt, subject)`.
pub fn compute_bucket_bps(env: &Env, key: &Symbol, salt: u64, subject: &Address) -> u32 {
    bucket_bps(env, key, salt, subject, b"rol1")
}

/// Evaluate a feature flag for `subject`, returning the full decision metadata.
pub fn evaluate_flag(env: &Env, key: &Symbol, subject: &Address) -> FlagEvaluation {
    if is_global_kill_switch_active(env) {
        return FlagEvaluation {
            enabled: false,
            variant: symbol_short!("off"),
            bucket_bps: 0,
            reason: EvalReason::GlobalKillSwitch,
            flag_version: 0,
        };
    }

    let Some(flag) = get_flag(env, key) else {
        return FlagEvaluation {
            enabled: false,
            variant: symbol_short!("off"),
            bucket_bps: 0,
            reason: EvalReason::FlagNotFound,
            flag_version: 0,
        };
    };

    let bucket_bps = compute_bucket_bps(env, key, flag.salt, subject);
    let disabled = |reason: EvalReason| FlagEvaluation {
        enabled: false,
        variant: flag.default_variant.clone(),
        bucket_bps,
        reason,
        flag_version: flag.version,
    };

    match flag.status {
        FlagStatus::Killed => return disabled(EvalReason::FlagKilled),
        FlagStatus::Disabled => return disabled(EvalReason::FlagDisabled),
        FlagStatus::Archived => return disabled(EvalReason::FlagArchived),
        FlagStatus::Active => {}
    }

    if is_denylisted(env, key, subject) {
        return disabled(EvalReason::Denylisted);
    }

    if is_allowlisted(env, key, subject) {
        return FlagEvaluation {
            enabled: true,
            variant: select_variant(env, &flag, subject),
            bucket_bps,
            reason: EvalReason::Allowlisted,
            flag_version: flag.version,
        };
    }

    let now = env.ledger().timestamp();
    let before_start = flag.start_time > 0 && now < flag.start_time;
    let after_end = flag.end_time > 0 && now >= flag.end_time;
    if before_start || after_end {
        return disabled(EvalReason::OutsideSchedule);
    }

    if bucket_bps < flag.rollout_bps {
        FlagEvaluation {
            enabled: true,
            variant: select_variant(env, &flag, subject),
            bucket_bps,
            reason: EvalReason::RolloutIncluded,
            flag_version: flag.version,
        }
    } else {
        disabled(EvalReason::RolloutExcluded)
    }
}

/// Convenience boolean check returning `true` when `key` is enabled for `subject`.
pub fn is_enabled(env: &Env, key: &Symbol, subject: &Address) -> bool {
    evaluate_flag(env, key, subject).enabled
}

/// Evaluate multiple flags for `subject` in a single contract call.
pub fn evaluate_batch(env: &Env, keys: &Vec<Symbol>, subject: &Address) -> Vec<FlagEvaluation> {
    let mut results = Vec::new(env);
    for i in 0..keys.len() {
        if let Some(key) = keys.get(i) {
            results.push_back(evaluate_flag(env, &key, subject));
        }
    }
    results
}

// ─── Unit Tests ──────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{contract, contractimpl, testutils::Address as _, testutils::Ledger};

    #[contract]
    struct Stub;

    #[contractimpl]
    impl Stub {}

    fn setup() -> (Env, Address, Address) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(Stub, ());
        let admin = Address::generate(&env);
        env.as_contract(&contract_id, || {
            initialize(&env, admin.clone()).unwrap();
        });
        (env, contract_id, admin)
    }

    #[test]
    fn test_initialize_and_transfer_admin() {
        let (env, contract_id, admin) = setup();
        let stranger = Address::generate(&env);
        let next_admin = Address::generate(&env);
        env.as_contract(&contract_id, || {
            assert_eq!(get_admin(&env), Ok(admin.clone()));
            assert_eq!(
                initialize(&env, admin.clone()),
                Err(FeatureFlagError::AlreadyInitialized)
            );
            assert_eq!(
                transfer_admin(&env, stranger.clone(), next_admin.clone()),
                Err(FeatureFlagError::Unauthorized)
            );
            transfer_admin(&env, admin, next_admin.clone()).unwrap();
            assert_eq!(get_admin(&env), Ok(next_admin));
        });
    }

    #[test]
    fn test_create_and_evaluate_gradual_rollout() {
        let (env, contract_id, admin) = setup();
        let key = symbol_short!("new_ui");
        env.as_contract(&contract_id, || {
            let flag = create_flag(
                &env,
                admin.clone(),
                key.clone(),
                5_000,
                42,
                0,
                0,
                symbol_short!("off"),
                Vec::new(&env),
            )
            .unwrap();
            assert_eq!(flag.status, FlagStatus::Active);
            assert_eq!(flag.version, 1);
            assert_eq!(list_flags(&env).len(), 1);

            let mut included = 0u32;
            let total = 200u32;
            for _ in 0..total {
                let user = Address::generate(&env);
                let first = evaluate_flag(&env, &key, &user);
                let second = evaluate_flag(&env, &key, &user);
                // Evaluation must be strictly deterministic for the same user.
                assert_eq!(first, second);
                assert_eq!(first.bucket_bps, compute_bucket_bps(&env, &key, 42, &user));
                if first.enabled {
                    assert_eq!(first.reason, EvalReason::RolloutIncluded);
                    assert_eq!(first.variant, symbol_short!("on"));
                    included += 1;
                } else {
                    assert_eq!(first.reason, EvalReason::RolloutExcluded);
                    assert_eq!(first.variant, symbol_short!("off"));
                }
            }
            // At 50% rollout over 200 addresses, distribution should be roughly balanced.
            assert!(included > 60 && included < 140);

            // Ramping to 100% enables all users.
            set_rollout_percent(&env, admin.clone(), key.clone(), 100).unwrap();
            let user = Address::generate(&env);
            assert!(is_enabled(&env, &key, &user));

            // Ramping to 0% disables the flag.
            set_rollout_bps(&env, admin, key.clone(), 0).unwrap();
            assert!(!is_enabled(&env, &key, &user));
        });
    }

    #[test]
    fn test_allowlist_and_denylist_precedence() {
        let (env, contract_id, admin) = setup();
        let key = symbol_short!("beta");
        let user = Address::generate(&env);
        env.as_contract(&contract_id, || {
            // Active flag with 1 bps (effectively off for almost all users).
            create_flag(
                &env,
                admin.clone(),
                key.clone(),
                1,
                1,
                0,
                0,
                symbol_short!("off"),
                Vec::new(&env),
            )
            .unwrap();

            // Allowlist forces inclusion.
            let a = admin.clone();
            let k = key.clone();
            let u = user.clone();
            assert!(set_allowlist(&env, a, k, u, true).is_ok());
            assert!(is_allowlisted(&env, &key, &user));
            let eval = evaluate_flag(&env, &key, &user);
            assert!(eval.enabled);
            assert_eq!(eval.reason, EvalReason::Allowlisted);

            // Denylist overrides allowlist.
            let a = admin.clone();
            let k = key.clone();
            let u = user.clone();
            assert!(set_denylist(&env, a, k, u, true).is_ok());
            assert!(is_denylisted(&env, &key, &user));
            let denied = evaluate_flag(&env, &key, &user);
            assert!(!denied.enabled);
            assert_eq!(denied.reason, EvalReason::Denylisted);

            // Clearing denylist restores allowlist behavior.
            let k = key.clone();
            let u = user.clone();
            assert!(set_denylist(&env, admin, k, u, false).is_ok());
            assert!(!is_denylisted(&env, &key, &user));
            assert_eq!(
                evaluate_flag(&env, &key, &user).reason,
                EvalReason::Allowlisted
            );
        });
    }

    #[test]
    fn test_ab_experiment_variants_and_validation() {
        let (env, contract_id, admin) = setup();
        let key = symbol_short!("exp_hud");
        env.as_contract(&contract_id, || {
            // Bad weights (do not sum to 10_000) must be rejected.
            let bad = Vec::from_array(
                &env,
                [FlagVariant {
                    name: symbol_short!("control"),
                    weight_bps: 4_000,
                }],
            );
            assert_eq!(
                create_flag(
                    &env,
                    admin.clone(),
                    key.clone(),
                    MAX_ROLLOUT_BPS,
                    7,
                    0,
                    0,
                    symbol_short!("control"),
                    bad,
                ),
                Err(FeatureFlagError::InvalidVariantWeights)
            );

            // Duplicate variant names must be rejected.
            let dup = Vec::from_array(
                &env,
                [
                    FlagVariant {
                        name: symbol_short!("control"),
                        weight_bps: 5_000,
                    },
                    FlagVariant {
                        name: symbol_short!("control"),
                        weight_bps: 5_000,
                    },
                ],
            );
            assert_eq!(
                create_flag(
                    &env,
                    admin.clone(),
                    key.clone(),
                    MAX_ROLLOUT_BPS,
                    7,
                    0,
                    0,
                    symbol_short!("control"),
                    dup,
                ),
                Err(FeatureFlagError::DuplicateVariant)
            );

            // Valid 50/50 experiment at 25% rollout still splits included users across both arms.
            let variants = Vec::from_array(
                &env,
                [
                    FlagVariant {
                        name: symbol_short!("control"),
                        weight_bps: 5_000,
                    },
                    FlagVariant {
                        name: symbol_short!("var_a"),
                        weight_bps: 5_000,
                    },
                ],
            );
            create_flag(
                &env,
                admin,
                key.clone(),
                2_500,
                99,
                0,
                0,
                symbol_short!("control"),
                variants,
            )
            .unwrap();

            let mut control_hits = 0u32;
            let mut variant_hits = 0u32;
            for _ in 0..240 {
                let user = Address::generate(&env);
                let eval = evaluate_flag(&env, &key, &user);
                if eval.enabled {
                    if eval.variant == symbol_short!("control") {
                        control_hits += 1;
                    } else if eval.variant == symbol_short!("var_a") {
                        variant_hits += 1;
                    }
                }
            }
            assert!(control_hits > 5);
            assert!(variant_hits > 5);
        });
    }

    #[test]
    fn test_emergency_kill_switches_and_operator_roles() {
        let (env, contract_id, admin) = setup();
        let operator = Address::generate(&env);
        let stranger = Address::generate(&env);
        let user = Address::generate(&env);
        let key = symbol_short!("bridge");

        env.as_contract(&contract_id, || {
            add_operator(&env, admin.clone(), operator.clone()).unwrap();
            assert!(is_operator(&env, &operator));

            create_flag(
                &env,
                admin.clone(),
                key.clone(),
                MAX_ROLLOUT_BPS,
                1,
                0,
                0,
                symbol_short!("off"),
                Vec::new(&env),
            )
            .unwrap();
            assert!(is_enabled(&env, &key, &user));

            // Stranger cannot trigger kill-switch.
            assert_eq!(
                trigger_kill_switch(&env, stranger.clone(), key.clone()),
                Err(FeatureFlagError::Unauthorized)
            );

            // Operator CAN trigger per-flag kill-switch immediately.
            let killed = trigger_kill_switch(&env, operator.clone(), key.clone()).unwrap();
            assert_eq!(killed.status, FlagStatus::Killed);
            assert_eq!(killed.rollout_bps, 0);
            let eval = evaluate_flag(&env, &key, &user);
            assert!(!eval.enabled);
            assert_eq!(eval.reason, EvalReason::FlagKilled);

            // Operator CANNOT restore a killed flag or bypass via set_rollout_bps.
            let op = operator.clone();
            let k = key.clone();
            assert_eq!(
                restore_flag(&env, op, k, MAX_ROLLOUT_BPS),
                Err(FeatureFlagError::Unauthorized)
            );
            assert_eq!(
                set_rollout_bps(&env, operator.clone(), key.clone(), 5_000),
                Err(FeatureFlagError::Unauthorized)
            );

            // Admin restores flag.
            let a = admin.clone();
            let k = key.clone();
            assert!(restore_flag(&env, a, k, MAX_ROLLOUT_BPS).is_ok());
            assert!(is_enabled(&env, &key, &user));

            // Operator can engage global kill-switch, but only admin can clear it.
            let engaged = set_global_kill_switch(&env, operator.clone(), true);
            assert!(engaged.is_ok());
            assert!(is_global_kill_switch_active(&env));
            assert_eq!(
                evaluate_flag(&env, &key, &user).reason,
                EvalReason::GlobalKillSwitch
            );
            assert_eq!(
                set_global_kill_switch(&env, operator.clone(), false),
                Err(FeatureFlagError::Unauthorized)
            );
            let cleared = set_global_kill_switch(&env, admin.clone(), false);
            assert!(cleared.is_ok());
            assert!(!is_global_kill_switch_active(&env));
            assert!(is_enabled(&env, &key, &user));

            remove_operator(&env, admin, operator.clone()).unwrap();
            assert!(!is_operator(&env, &operator));
        });
    }

    #[test]
    fn test_schedule_window_archive_batch_and_audit() {
        let (env, contract_id, admin) = setup();
        let user = Address::generate(&env);
        let key_a = symbol_short!("event_a");
        let key_b = symbol_short!("missing");

        env.ledger().set_timestamp(1_000);
        env.as_contract(&contract_id, || {
            // Invalid schedule rejected.
            assert_eq!(
                create_flag(
                    &env,
                    admin.clone(),
                    key_a.clone(),
                    MAX_ROLLOUT_BPS,
                    0,
                    2_000,
                    1_500,
                    symbol_short!("off"),
                    Vec::new(&env),
                ),
                Err(FeatureFlagError::InvalidSchedule)
            );

            create_flag(
                &env,
                admin.clone(),
                key_a.clone(),
                MAX_ROLLOUT_BPS,
                0,
                1_500,
                2_500,
                symbol_short!("off"),
                Vec::new(&env),
            )
            .unwrap();

            // Before window.
            assert_eq!(
                evaluate_flag(&env, &key_a, &user).reason,
                EvalReason::OutsideSchedule
            );

            // Inside window.
            env.ledger().set_timestamp(2_000);
            assert!(is_enabled(&env, &key_a, &user));

            // Batch evaluation handles existing + missing flags.
            let keys = Vec::from_array(&env, [key_a.clone(), key_b.clone()]);
            let batch = evaluate_batch(&env, &keys, &user);
            assert_eq!(batch.len(), 2);
            assert!(batch.get(0).unwrap().enabled);
            assert_eq!(batch.get(1).unwrap().reason, EvalReason::FlagNotFound);

            // Past window.
            env.ledger().set_timestamp(2_500);
            assert_eq!(
                evaluate_flag(&env, &key_a, &user).reason,
                EvalReason::OutsideSchedule
            );

            // Update and archive.
            let updated = update_flag(
                &env,
                admin.clone(),
                key_a.clone(),
                FlagStatus::Active,
                8_000,
                2,
                0,
                0,
                symbol_short!("off"),
                Vec::new(&env),
            )
            .unwrap();
            assert_eq!(updated.version, 2);

            let archived = archive_flag(&env, admin.clone(), key_a.clone()).unwrap();
            assert_eq!(archived.status, FlagStatus::Archived);
            assert_eq!(get_flag(&env, &key_a).unwrap().status, FlagStatus::Archived);
            assert_eq!(
                set_rollout_bps(&env, admin, key_a.clone(), 1_000),
                Err(FeatureFlagError::FlagArchived)
            );
            assert_eq!(
                evaluate_flag(&env, &key_a, &user).reason,
                EvalReason::FlagArchived
            );

            // Audit trail recorded create, update, archive.
            assert_eq!(get_audit_count(&env), 3);
            let last = get_audit_entry(&env, 3).unwrap();
            assert_eq!(last.action, symbol_short!("archive"));
            assert_eq!(last.flag_key, key_a);
        });
    }

    #[test]
    fn test_error_descriptors() {
        let d1 = FeatureFlagError::Unauthorized.descriptor();
        assert_eq!(d1.module, "feature_flags");
        assert_eq!(d1.kind, ErrorKind::Authorization);
        assert!(!d1.retryable);

        let d2 = FeatureFlagError::MaxFlagsReached.descriptor();
        assert_eq!(d2.kind, ErrorKind::ResourceLimit);
    }
}
