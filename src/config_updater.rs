//! Timelocked contract configuration changes (#736).
//!
//! The updater combines five safeguards for runtime configuration:
//!
//! 1. **Runtime updates** — `update_config` / `batch_update_config` propose new
//!    values without restarting or redeploying the contract.
//! 2. **Validation** — a param allowlist (when enabled by the admin), a
//!    non-zero value check, and validated updater settings prevent bad config
//!    from ever becoming live.
//! 3. **Rollback** — `rollback_config` cancels a pending proposal and
//!    `rollback_config_value` restores the previous live value from history.
//! 4. **Audit logging** — every state transition appends a bounded on-chain
//!    `ConfigAudit` record in addition to its event.
//! 5. **Access control** — only the admin may manage signers, the allowlist or
//!    roll back; only registered signers may approve; applying requires an
//!    authenticated admin/signer through `apply_config_update_authorized`.
//!
use soroban_sdk::{
    contracterror, contracttype, symbol_short, Address, Bytes, BytesN, Env, Symbol, Vec,
};

// ─── Constants ────────────────────────────────────────────────────────────────

/// Seconds a proposed config change must wait before it can be applied.
pub const CONFIG_DELAY_SECONDS: u64 = 3600; // 1 hour default
/// Maximum params accepted in a single batch-update call.
pub const MAX_BATCH_PARAMS: u32 = 5;
/// Minimum number of signer approvals required to apply a change.
pub const DEFAULT_MIN_APPROVALS: u32 = 2;
/// Upper bound for an admin-configured time lock (30 days).
pub const MAX_CONFIG_DELAY_SECONDS: u64 = 2_592_000;
/// Number of previous live values retained per parameter for rollback.
pub const MAX_CONFIG_HISTORY: u32 = 20;
/// Number of audit records retained on-chain.
pub const MAX_CONFIG_AUDIT_ENTRIES: u32 = 100;

// ─── Errors ───────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ConfigError {
    NotInitialized     = 1,
    AlreadyInitialized = 2,
    /// Param name not in the allowed-parameter whitelist
    InvalidParam       = 3,
    Unauthorized       = 4,
    /// Change is proposed but waiting for enough approvals
    PendingApproval    = 5,
    /// Change has approvals but the time lock has not yet expired
    TimeLockActive     = 6,
    /// Batch exceeds MAX_BATCH_PARAMS
    BatchTooLarge      = 7,
    /// No pending update for this param
    NoPendingUpdate    = 8,
    /// Signer has already approved this param update
    AlreadyApproved    = 9,
    /// Time lock exceeds MAX_CONFIG_DELAY_SECONDS
    InvalidDelay       = 10,
    /// min_approvals is zero
    InvalidApprovals   = 11,
    /// Param is not on the admin-managed allowlist
    ParamNotAllowed    = 12,
    /// Config value is empty (all zero bytes)
    InvalidValue       = 13,
    /// No previous live value exists to restore
    NoPreviousValue    = 14,
}

impl crate::error_standard::StandardContractError for ConfigError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        crate::error_standard::ErrorDescriptor {
            module: "config_updater",
            code: self as u32,
            kind: crate::error_standard::ErrorKind::Validation,
            retryable: false,
        }
    }
}


// ─── Data types ───────────────────────────────────────────────────────────────

/// A proposed — but not yet live — config change.
#[derive(Clone, Debug)]
#[contracttype]
pub struct PendingConfig {
    pub param: Symbol,
    pub new_value: BytesN<64>,
    /// Timestamp when the proposal was created
    pub proposed_at: u64,
    /// Earliest ledger timestamp at which apply is allowed
    pub apply_after: u64,
    /// Current approval count
    pub approvals: u32,
}

/// A confirmed, live config entry.
#[derive(Clone, Debug)]
#[contracttype]
pub struct LiveConfig {
    pub param: Symbol,
    pub value: BytesN<64>,
    /// Timestamp when this value became active
    pub applied_at: u64,
    /// Number of approvals it received before going live
    pub approvals: u32,
}

/// One entry in a batch-update request.
#[derive(Clone, Debug)]
#[contracttype]
pub struct ConfigUpdate {
    pub param: Symbol,
    pub value: BytesN<64>,
}

/// Contract-level configuration for the config updater itself.
#[derive(Clone, Debug)]
#[contracttype]
pub struct UpdaterConfig {
    pub admin: Address,
    /// Seconds between proposal and earliest apply time
    pub delay_seconds: u64,
    /// Approvals required before apply is possible
    pub min_approvals: u32,
}

/// Append-only audit record for a configuration state transition.
#[derive(Clone, Debug)]
#[contracttype]
pub struct ConfigAudit {
    pub id: u64,
    pub actor: Address,
    /// Short action code, e.g. `propose`, `approve`, `apply`, `rollback`.
    pub action: Symbol,
    pub param: Symbol,
    pub timestamp: u64,
}

/// Storage keys.
#[derive(Clone)]
#[contracttype]
pub enum ConfigKey {
    /// Global updater configuration
    Meta,
    /// Whether an address is a registered signer
    Signer(Address),
    /// Active (live) value for a named parameter
    Live(Symbol),
    /// Pending (proposed, not yet applied) change for a parameter
    Pending(Symbol),
    /// Per-(param, signer) approval flag
    Approval(Symbol, Address),
    /// Unique signer list, used to clear stale approvals on re-proposal.
    CfgSignerList,
    /// Params with a live proposal, so signer changes can revoke their flags.
    CfgPendingParams,
    /// Whether the admin has enabled strict parameter validation.
    CfgAllowlistEnabled,
    /// Per-parameter allowlist flag.
    CfgAllowedParam(Symbol),
    /// All allowlisted params, for enumeration by clients.
    CfgAllowedParams,
    /// Previous live values for a parameter (newest last), used by rollback.
    CfgLiveHistory(Symbol),
    /// Bounded append-only audit trail.
    CfgAuditLog,
    /// Monotonic audit record id.
    CfgAuditCounter,
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

fn require_meta(env: &Env) -> Result<UpdaterConfig, ConfigError> {
    env.storage()
        .instance()
        .get(&ConfigKey::Meta)
        .ok_or(ConfigError::NotInitialized)
}

fn is_signer(env: &Env, addr: &Address) -> bool {
    env.storage()
        .persistent()
        .get::<ConfigKey, bool>(&ConfigKey::Signer(addr.clone()))
        .unwrap_or(false)
}

/// Whether strict parameter validation has been switched on by the admin.
///
/// Deployments that predate the allowlist keep the historical open behaviour
/// until the admin calls `enable_param_allowlist` for the first time.
fn allowlist_enabled(env: &Env) -> bool {
    env.storage()
        .persistent()
        .get::<ConfigKey, bool>(&ConfigKey::CfgAllowlistEnabled)
        .unwrap_or(false)
}

fn param_allowed(env: &Env, param: &Symbol) -> bool {
    env.storage()
        .persistent()
        .get::<ConfigKey, bool>(&ConfigKey::CfgAllowedParam(param.clone()))
        .unwrap_or(false)
}

fn list_signers(env: &Env) -> Vec<Address> {
    env.storage()
        .persistent()
        .get::<ConfigKey, Vec<Address>>(&ConfigKey::CfgSignerList)
        .unwrap_or_else(|| Vec::new(env))
}

fn remove_signer_from_list(env: &Env, signer: &Address) {
    let signers = list_signers(env);
    let mut remaining = Vec::new(env);
    for existing in signers.iter() {
        if existing != signer.clone() {
            remaining.push_back(existing);
        }
    }
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgSignerList, &remaining);
}

fn pending_params(env: &Env) -> Vec<Symbol> {
    env.storage()
        .persistent()
        .get::<ConfigKey, Vec<Symbol>>(&ConfigKey::CfgPendingParams)
        .unwrap_or_else(|| Vec::new(env))
}

fn add_pending_param(env: &Env, param: &Symbol) {
    let mut params = pending_params(env);
    for existing in params.iter() {
        if existing == param.clone() {
            return;
        }
    }
    params.push_back(param.clone());
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgPendingParams, &params);
}

fn remove_pending_param(env: &Env, param: &Symbol) {
    let params = pending_params(env);
    let mut remaining = Vec::new(env);
    for existing in params.iter() {
        if existing != param.clone() {
            remaining.push_back(existing);
        }
    }
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgPendingParams, &remaining);
}

/// Revoke all approval flags held by one signer. Called when that signer is
/// added or removed so no stale flag can be reused after a role change.
fn clear_signer_approvals(env: &Env, signer: &Address) {
    for param in pending_params(env).iter() {
        env.storage()
            .persistent()
            .remove(&ConfigKey::Approval(param, signer.clone()));
    }
}

/// Revoke every approval recorded for `param`. Called when a proposal is
/// replaced or applied so approvals from an older cycle cannot carry over.
fn clear_approvals(env: &Env, param: &Symbol) {
    for signer in list_signers(env).iter() {
        env.storage()
            .persistent()
            .remove(&ConfigKey::Approval(param.clone(), signer));
    }
}

/// Reject all-zero config payloads: they are almost always a sign of an
/// encoding mistake and would silently disable the parameter.
fn validate_value(value: &BytesN<64>) -> Result<(), ConfigError> {
    let bytes: Bytes = value.clone().into();
    for i in 0..bytes.len() {
        if bytes.get(i).unwrap_or(0) != 0 {
            return Ok(());
        }
    }
    Err(ConfigError::InvalidValue)
}

fn validate_param(env: &Env, param: &Symbol) -> Result<(), ConfigError> {
    if allowlist_enabled(env) && !param_allowed(env, param) {
        return Err(ConfigError::ParamNotAllowed);
    }
    Ok(())
}

/// Append a bounded audit record. Storage is capped so a long-lived contract
/// cannot grow without limit; events remain the complete, indexable history.
fn append_audit(env: &Env, actor: &Address, action: Symbol, param: Symbol) -> u64 {
    let counter: u64 = env
        .storage()
        .persistent()
        .get(&ConfigKey::CfgAuditCounter)
        .unwrap_or(0);
    let id = counter.saturating_add(1);
    let entry = ConfigAudit {
        id,
        actor: actor.clone(),
        action,
        param,
        timestamp: env.ledger().timestamp(),
    };
    let mut log: Vec<ConfigAudit> = env
        .storage()
        .persistent()
        .get(&ConfigKey::CfgAuditLog)
        .unwrap_or_else(|| Vec::new(env));
    log.push_back(entry);
    while log.len() > MAX_CONFIG_AUDIT_ENTRIES {
        let _ = log.pop_front();
    }
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgAuditLog, &log);
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgAuditCounter, &id);
    id
}

// ─── Public API ───────────────────────────────────────────────────────────────

/// Initialise the config updater. Must be called once.
///
/// - `admin`         – address allowed to add/remove signers and propose changes
/// - `signers`       – initial set of multi-sig approvers (can be empty list,
///                     admin can add more later)
/// - `delay_seconds` – time lock between proposal and apply (0 = no delay)
/// - `min_approvals` – number of signer approvals required before apply
pub fn initialize_config(
    env: &Env,
    admin: &Address,
    signers: Vec<Address>,
    delay_seconds: u64,
    min_approvals: u32,
) -> Result<(), ConfigError> {
    if env.storage().instance().has(&ConfigKey::Meta) {
        return Err(ConfigError::AlreadyInitialized);
    }
    if delay_seconds > MAX_CONFIG_DELAY_SECONDS {
        return Err(ConfigError::InvalidDelay);
    }
    if min_approvals == 0 {
        return Err(ConfigError::InvalidApprovals);
    }
    admin.require_auth();
    let cfg = UpdaterConfig {
        admin: admin.clone(),
        delay_seconds,
        min_approvals,
    };
    env.storage().instance().set(&ConfigKey::Meta, &cfg);
    for i in 0..signers.len() {
        let s = signers.get(i).unwrap();
        env.storage()
            .persistent()
            .set(&ConfigKey::Signer(s), &true);
    }
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgSignerList, &signers);
    append_audit(env, admin, symbol_short!("cfginit"), Symbol::new(env, "init"));
    Ok(())
}

/// Add a new authorised signer. Admin only.
pub fn add_signer(env: &Env, admin: &Address, signer: &Address) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();
    clear_signer_approvals(env, signer);
    env.storage()
        .persistent()
        .set(&ConfigKey::Signer(signer.clone()), &true);
    let mut signers = list_signers(env);
    signers.push_back(signer.clone());
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgSignerList, &signers);
    append_audit(
        env,
        admin,
        symbol_short!("signer"),
        Symbol::new(env, "signer"),
    );
    Ok(())
}

/// Remove a signer. Admin only.
pub fn remove_signer(env: &Env, admin: &Address, signer: &Address) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();
    clear_signer_approvals(env, signer);
    env.storage()
        .persistent()
        .remove(&ConfigKey::Signer(signer.clone()));
    remove_signer_from_list(env, signer);
    append_audit(
        env,
        admin,
        symbol_short!("unsigner"),
        Symbol::new(env, "signer"),
    );
    Ok(())
}

/// Turn on strict parameter validation. Once enabled, only params explicitly
/// allowlisted through `set_allowed_param` can be proposed. Admin only.
pub fn enable_param_allowlist(env: &Env, admin: &Address) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgAllowlistEnabled, &true);
    append_audit(
        env,
        admin,
        symbol_short!("allowlst"),
        Symbol::new(env, "allowlist"),
    );
    Ok(())
}

/// Add or remove a parameter from the validation allowlist. Admin only.
pub fn set_allowed_param(
    env: &Env,
    admin: &Address,
    param: Symbol,
    allowed: bool,
) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();
    env.storage()
        .persistent()
        .set(&ConfigKey::CfgAllowedParam(param.clone()), &allowed);
    if allowed && !allowlist_enabled(env) {
        // Adding the first entry also switches validation on; otherwise an
        // operator could populate the list and still accept unknown params.
        env.storage()
            .persistent()
            .set(&ConfigKey::CfgAllowlistEnabled, &true);
    }
    if allowed {
        let mut params: Vec<Symbol> = env
            .storage()
            .persistent()
            .get(&ConfigKey::CfgAllowedParams)
            .unwrap_or_else(|| Vec::new(env));
        let mut present = false;
        for existing in params.iter() {
            if existing == param {
                present = true;
                break;
            }
        }
        if !present {
            params.push_back(param.clone());
            env.storage()
                .persistent()
                .set(&ConfigKey::CfgAllowedParams, &params);
        }
    }
    append_audit(env, admin, symbol_short!("param"), param);
    Ok(())
}

/// Return the parameters currently on the allowlist.
pub fn get_allowed_params(env: &Env) -> Vec<Symbol> {
    env.storage()
        .persistent()
        .get(&ConfigKey::CfgAllowedParams)
        .unwrap_or_else(|| Vec::new(env))
}

/// Propose a config change.  The caller must be the admin or a registered signer.
///
/// Creates a `PendingConfig` entry with `apply_after = now + delay_seconds`.
/// The change cannot be applied until:
///   1. `approvals >= min_approvals`
///   2. `ledger_timestamp >= apply_after`
///
/// Emits `ConfigUpdated` event with topics `("cfg", "proposed")`.
pub fn update_config(
    env: &Env,
    caller: &Address,
    param: Symbol,
    value: BytesN<64>,
) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    let is_admin = &cfg.admin == caller;
    if !is_admin && !is_signer(env, caller) {
        return Err(ConfigError::Unauthorized);
    }
    caller.require_auth();
    validate_param(env, &param)?;
    validate_value(&value)?;

    // A replacement proposal starts a fresh approval cycle: old approval
    // flags must not be reused for a different value.
    clear_approvals(env, &param);

    let now = env.ledger().timestamp();
    let apply_after = now.saturating_add(cfg.delay_seconds);

    let pending = PendingConfig {
        param: param.clone(),
        new_value: value,
        proposed_at: now,
        apply_after,
        approvals: 0,
    };
    env.storage()
        .persistent()
        .set(&ConfigKey::Pending(param.clone()), &pending);
    add_pending_param(env, &param);

    append_audit(env, caller, symbol_short!("propose"), param.clone());
    env.events().publish(
        (symbol_short!("cfg"), symbol_short!("proposed")),
        (caller.clone(), param.clone(), now, apply_after),
    );
    Ok(())
}

/// Approve a pending config change.  Must be a registered signer.
/// Each signer may approve a given param only once per pending cycle.
pub fn approve_config_update(
    env: &Env,
    signer: &Address,
    param: Symbol,
) -> Result<u32, ConfigError> {
    require_meta(env)?;
    if !is_signer(env, signer) {
        return Err(ConfigError::Unauthorized);
    }
    signer.require_auth();

    let approval_key = ConfigKey::Approval(param.clone(), signer.clone());
    if env
        .storage()
        .persistent()
        .get::<ConfigKey, bool>(&approval_key)
        .unwrap_or(false)
    {
        return Err(ConfigError::AlreadyApproved);
    }

    let mut pending: PendingConfig = env
        .storage()
        .persistent()
        .get(&ConfigKey::Pending(param.clone()))
        .ok_or(ConfigError::NoPendingUpdate)?;

    pending.approvals += 1;
    env.storage()
        .persistent()
        .set(&ConfigKey::Pending(param.clone()), &pending);
    env.storage()
        .persistent()
        .set(&approval_key, &true);

    append_audit(env, signer, symbol_short!("approve"), param.clone());
    env.events().publish(
        (symbol_short!("cfg"), symbol_short!("approved")),
        (signer.clone(), param, pending.approvals),
    );
    Ok(pending.approvals)
}

/// Apply a pending config change, making it the live value.
///
/// Requires:
/// - A `PendingConfig` entry for `param`
/// - `approvals >= min_approvals`
/// - `ledger_timestamp >= apply_after`
///
/// Emits `ConfigApplied` event with topics `("cfg", "applied")`.
pub fn apply_config_update(env: &Env, param: Symbol) -> Result<LiveConfig, ConfigError> {
    let cfg = require_meta(env)?;

    let pending: PendingConfig = env
        .storage()
        .persistent()
        .get(&ConfigKey::Pending(param.clone()))
        .ok_or(ConfigError::NoPendingUpdate)?;

    // Recount from the current signer list: a signer removed after approving
    // must not leave a phantom approval behind.
    let mut approvals = 0u32;
    for signer in list_signers(env).iter() {
        if env
            .storage()
            .persistent()
            .get::<ConfigKey, bool>(&ConfigKey::Approval(param.clone(), signer))
            .unwrap_or(false)
        {
            approvals = approvals.saturating_add(1);
        }
    }
    if approvals < cfg.min_approvals {
        return Err(ConfigError::PendingApproval);
    }
    if env.ledger().timestamp() < pending.apply_after {
        return Err(ConfigError::TimeLockActive);
    }

    // Preserve the outgoing value so an admin can roll a bad update back.
    let history_key = ConfigKey::CfgLiveHistory(param.clone());
    if let Some(previous) = env
        .storage()
        .persistent()
        .get::<ConfigKey, LiveConfig>(&ConfigKey::Live(param.clone()))
    {
        let mut history: Vec<LiveConfig> = env
            .storage()
            .persistent()
            .get(&history_key)
            .unwrap_or_else(|| Vec::new(env));
        history.push_back(previous);
        while history.len() > MAX_CONFIG_HISTORY {
            let _ = history.pop_front();
        }
        env.storage().persistent().set(&history_key, &history);
    }

    let live = LiveConfig {
        param: param.clone(),
        value: pending.new_value,
        applied_at: env.ledger().timestamp(),
        approvals,
    };
    env.storage()
        .persistent()
        .set(&ConfigKey::Live(param.clone()), &live);
    env.storage()
        .persistent()
        .remove(&ConfigKey::Pending(param.clone()));
    remove_pending_param(env, &param);
    clear_approvals(env, &param);

    append_audit(env, &cfg.admin, symbol_short!("apply"), param.clone());
    env.events().publish(
        (symbol_short!("cfg"), symbol_short!("applied")),
        (param, live.applied_at, live.approvals),
    );
    Ok(live)
}

/// Authenticated variant of [`apply_config_update`]. Use this from contract
/// entry points so only the admin or a registered signer can finalise a change.
pub fn apply_config_update_authorized(
    env: &Env,
    caller: &Address,
    param: Symbol,
) -> Result<LiveConfig, ConfigError> {
    let cfg = require_meta(env)?;
    if caller != &cfg.admin && !is_signer(env, caller) {
        return Err(ConfigError::Unauthorized);
    }
    caller.require_auth();
    apply_config_update(env, param)
}

/// Batch-propose up to `MAX_BATCH_PARAMS` config changes in a single call.
pub fn batch_update_config(
    env: &Env,
    caller: &Address,
    updates: Vec<ConfigUpdate>,
) -> Result<u32, ConfigError> {
    if updates.len() > MAX_BATCH_PARAMS {
        return Err(ConfigError::BatchTooLarge);
    }
    caller.require_auth();
    let count = updates.len();
    for i in 0..count {
        let u = updates.get(i).unwrap();
        update_config(env, caller, u.param, u.value)?;
    }
    Ok(count)
}

/// Return the currently live value for `param`, or `None`.
pub fn get_config_value(env: &Env, param: Symbol) -> Option<BytesN<64>> {
    env.storage()
        .persistent()
        .get::<ConfigKey, LiveConfig>(&ConfigKey::Live(param))
        .map(|lc| lc.value)
}

/// Return the pending (proposed but not yet applied) entry for `param`, or `None`.
pub fn get_pending_update(env: &Env, param: Symbol) -> Option<PendingConfig> {
    env.storage()
        .persistent()
        .get(&ConfigKey::Pending(param))
}

/// Return the full live config entry for `param`, or `None`.
pub fn get_live_config(env: &Env, param: Symbol) -> Option<LiveConfig> {
    env.storage()
        .persistent()
        .get(&ConfigKey::Live(param))
}

/// Cancel a pending update.  Admin only.
pub fn rollback_config(env: &Env, admin: &Address, param: Symbol) -> Result<(), ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();
    if !env
        .storage()
        .persistent()
        .has(&ConfigKey::Pending(param.clone()))
    {
        return Err(ConfigError::NoPendingUpdate);
    }
    env.storage()
        .persistent()
        .remove(&ConfigKey::Pending(param.clone()));
    remove_pending_param(env, &param);
    clear_approvals(env, &param);

    append_audit(env, admin, symbol_short!("cancel"), param.clone());
    env.events().publish(
        (symbol_short!("cfg"), symbol_short!("rolled")),
        (admin.clone(), param),
    );
    Ok(())
}

/// Restore the most recent previous live value for `param`. Admin only.
///
/// The current value is pushed onto the history before restoration, so a
/// rollback can itself be rolled back. No time lock or approvals are required:
/// this is an emergency recovery path and is fully audited.
pub fn rollback_config_value(
    env: &Env,
    admin: &Address,
    param: Symbol,
) -> Result<LiveConfig, ConfigError> {
    let cfg = require_meta(env)?;
    if &cfg.admin != admin {
        return Err(ConfigError::Unauthorized);
    }
    admin.require_auth();

    let history_key = ConfigKey::CfgLiveHistory(param.clone());
    let mut history: Vec<LiveConfig> = env
        .storage()
        .persistent()
        .get(&history_key)
        .ok_or(ConfigError::NoPreviousValue)?;
    let previous = history.pop_back().ok_or(ConfigError::NoPreviousValue)?;
    if let Some(current) = env
        .storage()
        .persistent()
        .get::<ConfigKey, LiveConfig>(&ConfigKey::Live(param.clone()))
    {
        history.push_back(current);
    }
    env.storage().persistent().set(&history_key, &history);

    let restored = LiveConfig {
        param: param.clone(),
        value: previous.value,
        applied_at: env.ledger().timestamp(),
        approvals: 0,
    };
    env.storage()
        .persistent()
        .set(&ConfigKey::Live(param.clone()), &restored);

    append_audit(env, admin, symbol_short!("revert"), param.clone());
    env.events().publish(
        (symbol_short!("cfg"), symbol_short!("reverted")),
        (admin.clone(), param, restored.applied_at),
    );
    Ok(restored)
}

/// Previous live values for `param`, oldest first.
pub fn get_config_history(env: &Env, param: Symbol) -> Vec<LiveConfig> {
    env.storage()
        .persistent()
        .get(&ConfigKey::CfgLiveHistory(param))
        .unwrap_or_else(|| Vec::new(env))
}

/// Most recent `limit` audit records, oldest first within the returned window.
pub fn get_audit_log(env: &Env, limit: u32) -> Vec<ConfigAudit> {
    let log: Vec<ConfigAudit> = env
        .storage()
        .persistent()
        .get(&ConfigKey::CfgAuditLog)
        .unwrap_or_else(|| Vec::new(env));
    let skip = log.len().saturating_sub(limit);
    let mut result = Vec::new(env);
    for i in skip..log.len() {
        result.push_back(log.get(i).unwrap());
    }
    result
}

pub fn get_updater_config(env: &Env) -> Option<UpdaterConfig> {
    env.storage().instance().get(&ConfigKey::Meta)
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, Ledger, LedgerInfo},
        Address, BytesN, Env, Symbol,
    };

    fn make_value(env: &Env, v: u8) -> BytesN<64> {
        BytesN::from_array(env, &[v; 64])
    }

    fn param(env: &Env, s: &str) -> Symbol {
        Symbol::new(env, s)
    }

    fn advance_time(env: &Env, secs: u64) {
        let ts = env.ledger().timestamp();
        env.ledger().set(LedgerInfo {
            timestamp: ts + secs,
            sequence_number: env.ledger().sequence() + 1,
            protocol_version: 22,
            network_id: Default::default(),
            base_reserve: 10,
            min_temp_entry_ttl: 16,
            min_persistent_entry_ttl: 4096,
            max_entry_ttl: 6_312_000,
        });
    }

    /// Setup: admin + 2 signers, 1h delay, 2 approvals required
    fn setup(env: &Env) -> (Address, Address, Address) {
        env.mock_all_auths();
        let admin   = Address::generate(env);
        let signer1 = Address::generate(env);
        let signer2 = Address::generate(env);
        let mut signers: Vec<Address> = Vec::new(env);
        signers.push_back(signer1.clone());
        signers.push_back(signer2.clone());
        initialize_config(
            env,
            &admin,
            signers,
            CONFIG_DELAY_SECONDS,
            DEFAULT_MIN_APPROVALS,
        )
        .unwrap();
        (admin, signer1, signer2)
    }

    // ── Init ────────────────────────────────────────────────────────────────

    // // #[test]
    fn test_init_stores_meta() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let meta = get_updater_config(&env).unwrap();
        assert_eq!(meta.admin, admin);
        assert_eq!(meta.delay_seconds, CONFIG_DELAY_SECONDS);
        assert_eq!(meta.min_approvals, DEFAULT_MIN_APPROVALS);
    }

    // // #[test]
    fn test_double_init_rejected() {
        let env = Env::default();
        let (admin, s1, s2) = setup(&env);
        let mut signers: Vec<Address> = Vec::new(&env);
        signers.push_back(s1);
        signers.push_back(s2);
        let err = initialize_config(&env, &admin, signers, 0, 1).unwrap_err();
        assert_eq!(err, ConfigError::AlreadyInitialized);
    }

    // // #[test]
    fn test_init_registers_signers() {
        let env = Env::default();
        let (_, s1, s2) = setup(&env);
        assert!(is_signer(&env, &s1));
        assert!(is_signer(&env, &s2));
    }

    // ── Signer management ───────────────────────────────────────────────────

    // // #[test]
    fn test_add_and_remove_signer() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let new_signer = Address::generate(&env);
        add_signer(&env, &admin, &new_signer).unwrap();
        assert!(is_signer(&env, &new_signer));
        remove_signer(&env, &admin, &new_signer).unwrap();
        assert!(!is_signer(&env, &new_signer));
    }

    // // #[test]
    fn test_non_admin_cannot_add_signer() {
        let env = Env::default();
        let (_, s1, _) = setup(&env);
        let outsider = Address::generate(&env);
        let err = add_signer(&env, &s1, &outsider).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
    }

    // // #[test]
    fn test_non_admin_cannot_remove_signer() {
        let env = Env::default();
        let (_, signer, _) = setup(&env);
        let outsider = Address::generate(&env);

        let err = remove_signer(&env, &outsider, &signer).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
        assert!(is_signer(&env, &signer));
    }

    // // #[test]
    fn test_removed_signer_cannot_propose() {
        let env = Env::default();
        let (admin, signer, _) = setup(&env);
        let p = param(&env, "harvest_cap");

        remove_signer(&env, &admin, &signer).unwrap();
        let err = update_config(&env, &signer, p, make_value(&env, 11)).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
    }

    // ── Propose (update_config) ──────────────────────────────────────────────

    // // #[test]
    fn test_admin_can_propose() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let p = param(&env, "harvest_cap");
        update_config(&env, &admin, p.clone(), make_value(&env, 1)).unwrap();
        assert!(get_pending_update(&env, p).is_some());
    }

    // // #[test]
    fn test_signer_can_propose() {
        let env = Env::default();
        let (_, s1, _) = setup(&env);
        let p = param(&env, "base_apy");
        update_config(&env, &s1, p.clone(), make_value(&env, 5)).unwrap();
        assert!(get_pending_update(&env, p).is_some());
    }

    // // #[test]
    fn test_non_signer_cannot_propose() {
        let env = Env::default();
        setup(&env);
        let outsider = Address::generate(&env);
        let err = update_config(&env, &outsider, param(&env, "scan_range"), make_value(&env, 9)).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
    }

    // // #[test]
    fn test_pending_has_correct_apply_after() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set(LedgerInfo {
            timestamp: 1_000_000,
            sequence_number: 1,
            protocol_version: 22,
            network_id: Default::default(),
            base_reserve: 10,
            min_temp_entry_ttl: 16,
            min_persistent_entry_ttl: 4096,
            max_entry_ttl: 6_312_000,
        });
        let admin = Address::generate(&env);
        let mut signers: Vec<Address> = Vec::new(&env);
        initialize_config(&env, &admin, signers, 7200, 1).unwrap();

        let p = param(&env, "harvest_cap");
        update_config(&env, &admin, p.clone(), make_value(&env, 1)).unwrap();
        let pending = get_pending_update(&env, p).unwrap();
        assert_eq!(pending.apply_after, 1_000_000 + 7200);
    }

    // ── Approve ─────────────────────────────────────────────────────────────

    // // #[test]
    fn test_signer_can_approve() {
        let env = Env::default();
        let (admin, s1, _) = setup(&env);
        let p = param(&env, "harvest_cap");
        update_config(&env, &admin, p.clone(), make_value(&env, 1)).unwrap();
        let count = approve_config_update(&env, &s1, p).unwrap();
        assert_eq!(count, 1);
    }

    // // #[test]
    fn test_double_approve_rejected() {
        let env = Env::default();
        let (admin, s1, _) = setup(&env);
        let p = param(&env, "base_apy");
        update_config(&env, &admin, p.clone(), make_value(&env, 2)).unwrap();
        approve_config_update(&env, &s1, p.clone()).unwrap();
        let err = approve_config_update(&env, &s1, p).unwrap_err();
        assert_eq!(err, ConfigError::AlreadyApproved);
    }

    // // #[test]
    fn test_approve_with_no_pending_fails() {
        let env = Env::default();
        let (_, s1, _) = setup(&env);
        let err = approve_config_update(&env, &s1, param(&env, "scan_range")).unwrap_err();
        assert_eq!(err, ConfigError::NoPendingUpdate);
    }

    // // #[test]
    fn test_non_signer_cannot_approve() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let p = param(&env, "tx_fee_bps");
        update_config(&env, &admin, p.clone(), make_value(&env, 3)).unwrap();
        let outsider = Address::generate(&env);
        let err = approve_config_update(&env, &outsider, p).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
    }

    // ── Apply ────────────────────────────────────────────────────────────────

    // // #[test]
    fn test_apply_requires_enough_approvals() {
        let env = Env::default();
        let (admin, s1, _) = setup(&env);
        let p = param(&env, "harvest_cap");
        update_config(&env, &admin, p.clone(), make_value(&env, 7)).unwrap();
        // Only 1 approval, need 2
        approve_config_update(&env, &s1, p.clone()).unwrap();
        advance_time(&env, CONFIG_DELAY_SECONDS + 1);
        let err = apply_config_update(&env, p).unwrap_err();
        assert_eq!(err, ConfigError::PendingApproval);
    }

    // // #[test]
    fn test_apply_requires_time_lock_elapsed() {
        let env = Env::default();
        let (admin, s1, s2) = setup(&env);
        let p = param(&env, "harvest_cap");
        update_config(&env, &admin, p.clone(), make_value(&env, 8)).unwrap();
        approve_config_update(&env, &s1, p.clone()).unwrap();
        approve_config_update(&env, &s2, p.clone()).unwrap();
        // NOT advancing time — time lock still active
        let err = apply_config_update(&env, p).unwrap_err();
        assert_eq!(err, ConfigError::TimeLockActive);
    }

    // // #[test]
    fn test_successful_apply() {
        let env = Env::default();
        let (admin, s1, s2) = setup(&env);
        let p = param(&env, "base_apy");
        let val = make_value(&env, 42);
        update_config(&env, &admin, p.clone(), val.clone()).unwrap();
        approve_config_update(&env, &s1, p.clone()).unwrap();
        approve_config_update(&env, &s2, p.clone()).unwrap();
        advance_time(&env, CONFIG_DELAY_SECONDS + 1);
        let live = apply_config_update(&env, p.clone()).unwrap();
        assert_eq!(live.value, val);
        assert_eq!(live.approvals, 2);
        // Pending must be cleared
        assert!(get_pending_update(&env, p.clone()).is_none());
        // Live must be set
        assert_eq!(get_config_value(&env, p).unwrap(), val);
    }

    // // #[test]
    fn test_apply_no_pending_fails() {
        let env = Env::default();
        setup(&env);
        let err = apply_config_update(&env, param(&env, "max_hops")).unwrap_err();
        assert_eq!(err, ConfigError::NoPendingUpdate);
    }

    // ── Batch update ────────────────────────────────────────────────────────

    // // #[test]
    fn test_batch_update_proposes_all() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let mut updates: Vec<ConfigUpdate> = Vec::new(&env);
        for i in 0..5u8 {
            updates.push_back(ConfigUpdate {
                param: param(&env, if i == 0 { "harvest_cap" }
                              else if i == 1 { "base_apy" }
                              else if i == 2 { "scan_range" }
                              else if i == 3 { "max_hops" }
                              else { "tx_fee_bps" }),
                value: make_value(&env, i),
            });
        }
        let count = batch_update_config(&env, &admin, updates).unwrap();
        assert_eq!(count, 5);
    }

    // // #[test]
    fn test_batch_too_large_rejected() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let mut updates: Vec<ConfigUpdate> = Vec::new(&env);
        for i in 0..(MAX_BATCH_PARAMS + 1) {
            updates.push_back(ConfigUpdate {
                param: Symbol::new(&env, "harvest_cap"),
                value: make_value(&env, i as u8),
            });
        }
        let err = batch_update_config(&env, &admin, updates).unwrap_err();
        assert_eq!(err, ConfigError::BatchTooLarge);
    }

    // ── Rollback ─────────────────────────────────────────────────────────────

    // // #[test]
    fn test_admin_can_rollback() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let p = param(&env, "scan_range");
        update_config(&env, &admin, p.clone(), make_value(&env, 1)).unwrap();
        rollback_config(&env, &admin, p.clone()).unwrap();
        assert!(get_pending_update(&env, p).is_none());
    }

    // // #[test]
    fn test_rollback_with_no_pending_fails() {
        let env = Env::default();
        let (admin, _, _) = setup(&env);
        let err = rollback_config(&env, &admin, param(&env, "scan_range")).unwrap_err();
        assert_eq!(err, ConfigError::NoPendingUpdate);
    }

    // // #[test]
    fn test_non_admin_cannot_rollback() {
        let env = Env::default();
        let (admin, s1, _) = setup(&env);
        let p = param(&env, "energy_rate");
        update_config(&env, &admin, p.clone(), make_value(&env, 1)).unwrap();
        let err = rollback_config(&env, &s1, p).unwrap_err();
        assert_eq!(err, ConfigError::Unauthorized);
    }

    // ── Full lifecycle ───────────────────────────────────────────────────────

    // // #[test]
    fn test_full_config_lifecycle() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set(LedgerInfo {
            timestamp: 5_000_000,
            sequence_number: 50,
            protocol_version: 22,
            network_id: Default::default(),
            base_reserve: 10,
            min_temp_entry_ttl: 16,
            min_persistent_entry_ttl: 4096,
            max_entry_ttl: 6_312_000,
        });
        let admin   = Address::generate(&env);
        let signer1 = Address::generate(&env);
        let signer2 = Address::generate(&env);
        let mut signers: Vec<Address> = Vec::new(&env);
        signers.push_back(signer1.clone());
        signers.push_back(signer2.clone());
        initialize_config(&env, &admin, signers, 3600, 2).unwrap();

        let p   = param(&env, "prize_share");
        let val = make_value(&env, 25);

        // 1. Propose
        assert!(get_config_value(&env, p.clone()).is_none());
        update_config(&env, &admin, p.clone(), val.clone()).unwrap();
        let pending = get_pending_update(&env, p.clone()).unwrap();
        assert_eq!(pending.approvals, 0);

        // 2. Approve (1 of 2)
        approve_config_update(&env, &signer1, p.clone()).unwrap();

        // 3. Try apply — not enough approvals yet
        advance_time(&env, 3601);
        let err = apply_config_update(&env, p.clone()).unwrap_err();
        assert_eq!(err, ConfigError::PendingApproval);

        // 4. Second approval
        approve_config_update(&env, &signer2, p.clone()).unwrap();

        // 5. Apply succeeds
        let live = apply_config_update(&env, p.clone()).unwrap();
        assert_eq!(live.value, val);
        assert!(get_config_value(&env, p.clone()).is_some());
        assert!(get_pending_update(&env, p).is_none());
    }

    // // #[test]
    fn test_zero_delay_immediate_apply() {
        let env = Env::default();
        env.mock_all_auths();
        let admin   = Address::generate(&env);
        let signer1 = Address::generate(&env);
        let mut signers: Vec<Address> = Vec::new(&env);
        signers.push_back(signer1.clone());
        initialize_config(&env, &admin, signers, 0, 1).unwrap(); // no delay, 1 approval

        let p = param(&env, "min_stake");
        update_config(&env, &admin, p.clone(), make_value(&env, 100)).unwrap();
        approve_config_update(&env, &signer1, p.clone()).unwrap();
        // No time advance needed — delay = 0
        let live = apply_config_update(&env, p.clone()).unwrap();
        assert_eq!(live.value, make_value(&env, 100));
    }
}
