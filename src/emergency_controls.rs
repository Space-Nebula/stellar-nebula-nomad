//! Emergency pause and delayed recovery controls.
//!
use soroban_sdk::{contracterror, contracttype, symbol_short, Address, Env, Symbol, Vec};

/// Time delay required before an unpause can be executed (1 hour in seconds).
pub const UNPAUSE_DELAY: u64 = 3_600;

// ─── Storage Keys ─────────────────────────────────────────────────────────

#[derive(Clone)]
#[contracttype]
pub enum EmergencyKey {
    /// Global pause flag.
    EmergencyPaused,
    /// Authorized admin addresses (multi-sig set at deployment).
    Admins,
    /// Ledger timestamp after which unpause is permitted.
    UnpauseAt,
}

// ─── Errors ───────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum EmergencyError {
    /// Contract is currently paused — operation blocked.
    ContractPaused = 1,
    /// Caller is not an authorized admin.
    NotAdmin = 2,
    /// Contract is not paused; cannot unpause.
    NotPaused = 3,
    /// Time-delayed unpause window has not elapsed.
    UnpauseDelayNotMet = 4,
    /// Admin set has already been initialized.
    AlreadyInitialized = 5,
    /// Admin list must contain at least one address.
    EmptyAdminSet = 6,
}

impl crate::error_standard::StandardContractError for EmergencyError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::ContractPaused | Self::UnpauseDelayNotMet => (ErrorKind::Conflict, true),
            Self::NotAdmin => (ErrorKind::Authorization, false),
            Self::NotPaused | Self::AlreadyInitialized => (ErrorKind::Conflict, false),
            Self::EmptyAdminSet => (ErrorKind::Validation, false),
        };
        crate::error_standard::ErrorDescriptor {
            module: "emergency_controls",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Internal Helpers ────────────────────────────────────────────────────

fn is_admin(env: &Env, caller: &Address) -> bool {
    let admins: Vec<Address> = env
        .storage()
        .instance()
        .get(&EmergencyKey::Admins)
        .unwrap_or_else(|| Vec::new(env));

    for i in 0..admins.len() {
        if admins.get(i).unwrap() == *caller {
            return true;
        }
    }
    false
}

fn require_admin(env: &Env, caller: &Address) -> Result<(), EmergencyError> {
    if !is_admin(env, caller) {
        return Err(EmergencyError::NotAdmin);
    }
    Ok(())
}

// ─── Public API ──────────────────────────────────────────────────────────

/// Initialize the multi-sig admin set at deployment.
///
/// Must be called exactly once. `admins` must contain at least one address.
/// Each admin must authorize this call.
pub fn initialize_admins(env: &Env, admins: Vec<Address>) -> Result<(), EmergencyError> {
    if env.storage().instance().has(&EmergencyKey::Admins) {
        return Err(EmergencyError::AlreadyInitialized);
    }
    if admins.len() == 0 {
        return Err(EmergencyError::EmptyAdminSet);
    }

    for i in 0..admins.len() {
        admins.get(i).unwrap().require_auth();
    }

    env.storage().instance().set(&EmergencyKey::Admins, &admins);
    env.storage()
        .instance()
        .set(&EmergencyKey::EmergencyPaused, &false);

    Ok(())
}

/// Check that the contract is not paused. Returns `ContractPaused` if paused.
///
/// Call this at the top of every mutating function to apply the pause guard.
pub fn require_not_paused(env: &Env) -> Result<(), EmergencyError> {
    let paused: bool = env
        .storage()
        .instance()
        .get(&EmergencyKey::EmergencyPaused)
        .unwrap_or(false);
    if paused {
        return Err(EmergencyError::ContractPaused);
    }
    Ok(())
}

/// Instantly freeze all mutating contract functions. Admin-only.
///
/// Emits a `ContractPaused` event with the caller and timestamp.
pub fn pause_contract(env: &Env, admin: &Address) -> Result<(), EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    env.storage()
        .instance()
        .set(&EmergencyKey::EmergencyPaused, &true);

    env.events().publish(
        (symbol_short!("ctrl"), symbol_short!("paused")),
        (admin.clone(), env.ledger().timestamp()),
    );

    Ok(())
}

/// Schedule an unpause by recording the earliest allowed unpause timestamp.
///
/// The actual unpause is gated by `UNPAUSE_DELAY` (1 hour). Admin-only.
pub fn schedule_unpause(env: &Env, admin: &Address) -> Result<u64, EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    let paused: bool = env
        .storage()
        .instance()
        .get(&EmergencyKey::EmergencyPaused)
        .unwrap_or(false);
    if !paused {
        return Err(EmergencyError::NotPaused);
    }

    let unpause_at = env.ledger().timestamp() + UNPAUSE_DELAY;
    env.storage()
        .instance()
        .set(&EmergencyKey::UnpauseAt, &unpause_at);

    Ok(unpause_at)
}

/// Execute the scheduled unpause once the delay has elapsed. Admin-only.
///
/// Must call `schedule_unpause` first. Emits a `ContractUnpaused` event.
pub fn execute_unpause(env: &Env, admin: &Address) -> Result<(), EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    let unpause_at: u64 = env
        .storage()
        .instance()
        .get(&EmergencyKey::UnpauseAt)
        .unwrap_or(u64::MAX);

    if env.ledger().timestamp() < unpause_at {
        return Err(EmergencyError::UnpauseDelayNotMet);
    }

    env.storage()
        .instance()
        .set(&EmergencyKey::EmergencyPaused, &false);
    env.storage().instance().remove(&EmergencyKey::UnpauseAt);

    env.events().publish(
        (symbol_short!("ctrl"), symbol_short!("unpaused")),
        (admin.clone(), env.ledger().timestamp()),
    );

    Ok(())
}

/// Admin-only recovery of stuck funds/resources from the contract.
///
/// `resource` is the asset symbol identifying the token to recover.
/// Emits an `EmergencyWithdraw` event for on-chain auditability.
///
/// Note: actual token transfer is handled by the calling contract
/// via the Soroban token interface; this function records intent
/// and emits the event for indexer consumption.
pub fn emergency_withdraw(
    env: &Env,
    admin: &Address,
    resource: Symbol,
) -> Result<(), EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    env.events().publish(
        (symbol_short!("ctrl"), symbol_short!("emrg_wd")),
        (admin.clone(), resource, env.ledger().timestamp()),
    );

    Ok(())
}

/// Returns `true` if the contract is currently paused.
pub fn is_paused(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&EmergencyKey::EmergencyPaused)
        .unwrap_or(false)
}

/// Returns the current admin list.
pub fn get_admins(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&EmergencyKey::Admins)
        .unwrap_or_else(|| Vec::new(env))
}

// ─── Circuit Breaker ─────────────────────────────────────────────────────────

/// A configurable circuit-breaker threshold that auto-pauses the contract once
/// a failure counter exceeds the configured limit.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct CircuitBreakerConfig {
    /// How many failures are tolerated before the circuit trips.
    pub failure_threshold: u32,
    /// Window in seconds over which failures are counted.
    pub window_secs: u64,
}

#[derive(Clone)]
#[contracttype]
pub enum CircuitBreakerKey {
    Config,
    /// Rolling failure count inside the current window.
    FailureCount,
    /// Start of the current counting window.
    WindowStart,
}

/// Configure the circuit breaker. Admin-only.
pub fn set_circuit_breaker(
    env: &Env,
    admin: &Address,
    config: &CircuitBreakerConfig,
) -> Result<(), EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    env.storage()
        .instance()
        .set(&CircuitBreakerKey::Config, config);

    Ok(())
}

/// Record one failure event. If the rolling count exceeds the configured
/// threshold the contract is paused automatically.
///
/// Returns `true` when the circuit tripped on this call.
pub fn record_failure(env: &Env) -> bool {
    let Some(config) = env
        .storage()
        .instance()
        .get::<_, CircuitBreakerConfig>(&CircuitBreakerKey::Config)
    else {
        return false;
    };

    let now = env.ledger().timestamp();
    let window_start: u64 = env
        .storage()
        .instance()
        .get(&CircuitBreakerKey::WindowStart)
        .unwrap_or(now);

    // Reset count when the window has elapsed.
    let count: u32 = if now.saturating_sub(window_start) >= config.window_secs {
        env.storage()
            .instance()
            .set(&CircuitBreakerKey::WindowStart, &now);
        0
    } else {
        env.storage()
            .instance()
            .get(&CircuitBreakerKey::FailureCount)
            .unwrap_or(0)
    };

    let next = count.saturating_add(1);
    env.storage()
        .instance()
        .set(&CircuitBreakerKey::FailureCount, &next);

    if next >= config.failure_threshold {
        env.storage()
            .instance()
            .set(&EmergencyKey::EmergencyPaused, &true);
        env.events().publish(
            (symbol_short!("ctrl"), symbol_short!("cb_trip")),
            (next, env.ledger().timestamp()),
        );
        return true;
    }

    false
}

/// Returns the current failure count in the active window.
pub fn get_failure_count(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&CircuitBreakerKey::FailureCount)
        .unwrap_or(0)
}

// ─── Admin Override ───────────────────────────────────────────────────────────

/// Immediately overrides the pause state without the normal time-delay
/// requirement. Intended for high-severity incidents where waiting for the
/// standard `schedule_unpause` / `execute_unpause` cycle is not acceptable.
///
/// Admin-only. Emits an `AdminOverride` event.
pub fn admin_override_pause_state(
    env: &Env,
    admin: &Address,
    pause: bool,
) -> Result<(), EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    env.storage()
        .instance()
        .set(&EmergencyKey::EmergencyPaused, &pause);

    // Clear any pending unpause schedule when force-pausing.
    if pause {
        env.storage().instance().remove(&EmergencyKey::UnpauseAt);
    }

    env.events().publish(
        (symbol_short!("ctrl"), symbol_short!("override")),
        (admin.clone(), pause, env.ledger().timestamp()),
    );

    Ok(())
}

// ─── Incident Response ────────────────────────────────────────────────────────

/// A lightweight incident record stored on-chain for auditability.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct IncidentRecord {
    pub id: u32,
    pub reporter: Address,
    pub severity: u32,
    pub timestamp: u64,
    /// Short description tag (up to 9 chars as a Symbol).
    pub tag: Symbol,
}

#[derive(Clone)]
#[contracttype]
pub enum IncidentKey {
    /// Auto-increment counter.
    Count,
    /// Individual incident keyed by ID.
    Record(u32),
}

/// Log an incident record on-chain. Admin-only.
///
/// `severity` is a caller-defined 1–5 scale (1 = low, 5 = critical).
/// Returns the new incident ID.
pub fn log_incident(
    env: &Env,
    admin: &Address,
    severity: u32,
    tag: Symbol,
) -> Result<u32, EmergencyError> {
    admin.require_auth();
    require_admin(env, admin)?;

    let id: u32 = env
        .storage()
        .instance()
        .get(&IncidentKey::Count)
        .unwrap_or(0);

    let record = IncidentRecord {
        id,
        reporter: admin.clone(),
        severity,
        timestamp: env.ledger().timestamp(),
        tag: tag.clone(),
    };

    env.storage()
        .instance()
        .set(&IncidentKey::Record(id), &record);
    env.storage()
        .instance()
        .set(&IncidentKey::Count, &(id + 1));

    env.events().publish(
        (symbol_short!("ctrl"), symbol_short!("incident")),
        (id, severity, tag, env.ledger().timestamp()),
    );

    Ok(id)
}

/// Retrieve an incident record by ID.
pub fn get_incident(env: &Env, id: u32) -> Option<IncidentRecord> {
    env.storage().instance().get(&IncidentKey::Record(id))
}

/// Total number of incidents logged.
pub fn get_incident_count(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&IncidentKey::Count)
        .unwrap_or(0)
}
