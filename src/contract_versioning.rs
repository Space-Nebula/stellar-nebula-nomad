//! Contract version metadata and compatibility checks.
//!
//! Provides a lightweight on-chain version registry used by migration flows:
//! - version tracking
//! - upgrade path registration
//! - migration/rollback records
//! - compatibility checks
use soroban_sdk::{contracterror, contracttype, symbol_short, Address, Bytes, Env, Symbol, Vec};
/// Current contract version (starts at 1 at deployment).
pub const CURRENT_VERSION: u32 = 1;

/// Maximum records to migrate in a single batch.
pub const MIGRATION_BATCH_SIZE: u32 = 50;

/// ─── Storage Keys ─────────────────────────────────────────────────────────────

#[derive(Clone)]
#[contracttype]
pub enum VersioningKey {
    /// Global version counter.
    VersioningVersion,
    /// Migration status for a given (old_version, new_version) pair.
    MigrationStatus(u32, u32),
    /// Temporary storage for batch migration state.
    MigrationBatch(u32),
    /// Per-address opt-in flag for automatic migration.
    AutoMigrate(Address),
    /// Registered supported upgrade path: (from, to) -> UpgradePath.
    UpgradePath(u32, u32),
    /// Rollback record for a version pair.
    RollbackStatus(u32, u32),
    /// Last known compatible minimum version.
    MinCompatibleVersion,
}

/// ─── Errors ─────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum VersioningError {
    /// Target version is not supported.
    IncompatibleVersion = 1,
    /// Migration already completed for this version pair.
    AlreadyMigrated = 2,
    /// Migration is still in progress.
    MigrationInProgress = 3,
    /// Batch size exceeds limit.
    BatchTooLarge = 4,
    /// Caller is not authorized to trigger migration.
    NotAuthorized = 5,
    /// Upgrade path is not registered.
    UpgradePathMissing = 6,
    /// No migration exists to roll back.
    NothingToRollback = 7,
}

impl crate::error_standard::StandardContractError for VersioningError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::IncompatibleVersion | Self::AlreadyMigrated | Self::NothingToRollback => {
                (ErrorKind::Conflict, false)
            }
            Self::MigrationInProgress => (ErrorKind::Conflict, true),
            Self::BatchTooLarge => (ErrorKind::ResourceLimit, false),
            Self::NotAuthorized => (ErrorKind::Authorization, false),
            Self::UpgradePathMissing => (ErrorKind::NotFound, false),
        };
        crate::error_standard::ErrorDescriptor {
            module: "contract_versioning",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

/// ─── Data Types ─────────────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct MigrationRecord {
    pub from_version: u32,
    pub to_version: u32,
    pub migrated_at: u64,
    pub record_count: u32,
}

/// Registered, explicit upgrade path between two versions.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct UpgradePath {
    pub from_version: u32,
    pub to_version: u32,
    /// Human/operator label (e.g. "v1_to_v2").
    pub label: Symbol,
    pub registered_at: u64,
    pub active: bool,
}

/// Rollback record for an applied migration.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct RollbackRecord {
    pub from_version: u32,
    pub to_version: u32,
    pub rolled_back_at: u64,
    pub reason: Symbol,
}

/// ─── Public API ─────────────────────────────────────────────────────────────

/// Initialize the versioning system at deployment.
pub fn initialize_version(env: &Env) {
    if !env
        .storage()
        .instance()
        .has(&VersioningKey::VersioningVersion)
    {
        env.storage()
            .instance()
            .set(&VersioningKey::VersioningVersion, &CURRENT_VERSION);
    }
    if !env
        .storage()
        .instance()
        .has(&VersioningKey::MinCompatibleVersion)
    {
        env.storage()
            .instance()
            .set(&VersioningKey::MinCompatibleVersion, &1u32);
    }
}

/// Get the current contract version.
pub fn get_version(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&VersioningKey::VersioningVersion)
        .unwrap_or(CURRENT_VERSION)
}

/// Set current version (admin-governed via migration flow / contract admin checks upstream).
pub fn set_version(env: &Env, version: u32) {
    env.storage()
        .instance()
        .set(&VersioningKey::VersioningVersion, &version);
}

/// Register an allowed upgrade path. Requires caller auth (admin gate should be enforced by caller).
pub fn register_upgrade_path(
    env: &Env,
    admin: &Address,
    from_version: u32,
    to_version: u32,
    label: Symbol,
) -> UpgradePath {
    admin.require_auth();
    let path = UpgradePath {
        from_version,
        to_version,
        label,
        registered_at: env.ledger().timestamp(),
        active: true,
    };
    env.storage()
        .instance()
        .set(&VersioningKey::UpgradePath(from_version, to_version), &path);
    env.events().publish(
        (symbol_short!("version"), symbol_short!("path")),
        (from_version, to_version),
    );
    path
}

/// Get a registered upgrade path.
pub fn get_upgrade_path(env: &Env, from_version: u32, to_version: u32) -> Option<UpgradePath> {
    env.storage()
        .instance()
        .get(&VersioningKey::UpgradePath(from_version, to_version))
}

/// Check compatibility for a given version against the current/min-compatible window.
pub fn check_compatibility(env: &Env, version: u32) -> Result<(), VersioningError> {
    let current = get_version(env);
    let min_compatible: u32 = env
        .storage()
        .instance()
        .get(&VersioningKey::MinCompatibleVersion)
        .unwrap_or(1u32);
    if version < min_compatible || version > current {
        return Err(VersioningError::IncompatibleVersion);
    }
    Ok(())
}

/// Set minimum compatible schema/data version.
pub fn set_min_compatible_version(env: &Env, admin: &Address, version: u32) {
    admin.require_auth();
    env.storage()
        .instance()
        .set(&VersioningKey::MinCompatibleVersion, &version);
}

/// Enable/disable automatic migration for a caller.
pub fn set_auto_migrate(env: &Env, caller: &Address, enabled: bool) {
    caller.require_auth();
    if enabled {
        env.storage()
            .instance()
            .set(&VersioningKey::AutoMigrate(caller.clone()), &true);
    } else {
        env.storage()
            .instance()
            .remove(&VersioningKey::AutoMigrate(caller.clone()));
    }
}

/// Trigger migration from old_version to new_version.
/// Supports batch migration up to MIGRATION_BATCH_SIZE records.
/// Requires a registered upgrade path for the version pair.
pub fn migrate_data(
    env: &Env,
    caller: &Address,
    old_version: u32,
    new_version: u32,
    batch: Vec<Bytes>,
) -> Result<MigrationRecord, VersioningError> {
    caller.require_auth();

    if (batch.len() as u32) > MIGRATION_BATCH_SIZE {
        return Err(VersioningError::BatchTooLarge);
    }

    let current = get_version(env);
    if new_version > current {
        return Err(VersioningError::IncompatibleVersion);
    }

    let path: Option<UpgradePath> = get_upgrade_path(env, old_version, new_version);
    match path {
        Some(p) if p.active => {}
        _ => return Err(VersioningError::UpgradePathMissing),
    }

    let status_key = VersioningKey::MigrationStatus(old_version, new_version);
    if env
        .storage()
        .instance()
        .get::<VersioningKey, MigrationRecord>(&status_key)
        .is_some()
    {
        return Err(VersioningError::AlreadyMigrated);
    }

    // Placeholder: actual migration logic would be contract-specific.
    // Here we record the migration and mark the version as advanced.
    let record = MigrationRecord {
        from_version: old_version,
        to_version: new_version,
        migrated_at: env.ledger().timestamp(),
        record_count: batch.len() as u32,
    };

    env.storage().instance().set(&status_key, &record);
    // Persist last migrated batch marker for observability/partial recovery flows.
    env.storage()
        .instance()
        .set(&VersioningKey::MigrationBatch(new_version), &record.record_count);
    set_version(env, new_version);

    env.events().publish(
        (symbol_short!("version"), symbol_short!("migrated")),
        (
            caller.clone(),
            old_version,
            new_version,
            record.record_count,
            record.migrated_at,
        ),
    );

    Ok(record)
}

/// Record/execute a logical rollback marker for a migration pair.
/// Actual state rollback is handled by migration framework snapshots; this tracks compatibility state.
pub fn rollback_migration(
    env: &Env,
    admin: &Address,
    from_version: u32,
    to_version: u32,
    reason: Symbol,
) -> Result<RollbackRecord, VersioningError> {
    admin.require_auth();

    let status_key = VersioningKey::MigrationStatus(from_version, to_version);
    if env
        .storage()
        .instance()
        .get::<VersioningKey, MigrationRecord>(&status_key)
        .is_none()
    {
        return Err(VersioningError::NothingToRollback);
    }

    let record = RollbackRecord {
        from_version,
        to_version,
        rolled_back_at: env.ledger().timestamp(),
        reason,
    };
    env.storage()
        .instance()
        .set(&VersioningKey::RollbackStatus(from_version, to_version), &record);
    set_version(env, from_version);

    env.events().publish(
        (symbol_short!("version"), symbol_short!("rollback")),
        (from_version, to_version),
    );
    Ok(record)
}

/// Check if automatic migration is enabled for the caller.
pub fn is_auto_migrate_enabled(env: &Env, caller: &Address) -> bool {
    env.storage()
        .instance()
        .get(&VersioningKey::AutoMigrate(caller.clone()))
        .unwrap_or(false)
}

/// Get migration record for a version pair, if any.
pub fn get_migration_record(
    env: &Env,
    old_version: u32,
    new_version: u32,
) -> Option<MigrationRecord> {
    env.storage()
        .instance()
        .get(&VersioningKey::MigrationStatus(old_version, new_version))
}

/// Get rollback record for a version pair, if any.
pub fn get_rollback_record(
    env: &Env,
    old_version: u32,
    new_version: u32,
) -> Option<RollbackRecord> {
    env.storage()
        .instance()
        .get(&VersioningKey::RollbackStatus(old_version, new_version))
}
