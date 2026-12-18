//! Verifiable multi-source randomness oracle with commit-reveal entropy
//! collection, quorum and deadline enforcement, replay protection,
//! modulo-bias-free range derivation, persistent audit trail, and multi-layer
//! fallback support.

use soroban_sdk::{
    contracterror, contracttype, symbol_short, xdr::ToXdr, Address, Bytes, BytesN, Env, Symbol, Vec,
};

/// Maximum number of seeds to keep in the rolling entropy pool.
pub const MAX_ENTROPY_POOL_SIZE: u32 = 10;

/// Maximum number of registered oracle entropy contributors.
pub const MAX_ORACLE_CONTRIBUTORS: u32 = 16;

/// Default minimum reveals required to finalize an entropy round.
pub const DEFAULT_QUORUM: u32 = 2;

/// Default commit phase duration in seconds (5 minutes).
pub const DEFAULT_COMMIT_WINDOW_SECS: u64 = 300;

/// Default reveal phase duration in seconds (5 minutes).
pub const DEFAULT_REVEAL_WINDOW_SECS: u64 = 300;

/// Maximum duration allowed for either commit or reveal windows (24 hours).
pub const MAX_WINDOW_SECS: u64 = 86_400;

/// Basis-points denominator used for unbiased probability rolls (`10_000 = 100%`).
pub const BPS_DENOMINATOR: u32 = 10_000;

/// Maximum rejection-sampling attempts before aborting an unbiased range draw.
const MAX_REJECTION_ATTEMPTS: u32 = 32;

// ─── Storage Keys ──────────────────────────────────────────────────────────

/// Storage keys for the randomness oracle module.
#[derive(Clone)]
#[contracttype]
pub enum OracleKey {
    /// Entropy pool: rolling buffer of the last `MAX_ENTROPY_POOL_SIZE` seeds.
    EntropyPool,
    /// Previous generated seed used as primary fallback.
    PreviousHash,
    /// Oracle configuration (admin, quorum, commit/reveal windows).
    RngConfig,
    /// Ordered list of authorized oracle contributor addresses.
    RngContributors,
    /// Monotonically increasing entropy round counter.
    RngRoundCounter,
    /// Entropy round metadata keyed by `round_id`.
    RngRound(u64),
    /// Contributor commitment keyed by `(round_id, contributor)`.
    RngCommit(u64, Address),
    /// Revealed contributor secret and salt keyed by `(round_id, contributor)`.
    RngReveal(u64, Address),
    /// Total number of persisted audit trail entries.
    RngAuditCount,
    /// Immutable randomness audit trail entry keyed by `audit_id`.
    RngAuditEntry(u64),
    /// Replay-protection marker keyed by consumed nonce digest.
    RngUsedNonce(BytesN<32>),
}

// ─── Errors ───────────────────────────────────────────────────────────────

/// Typed errors returned by the randomness oracle module.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum OracleError {
    /// The provided seed failed validation (e.g. all zeros).
    SeedInvalid = 1,
    /// Fallback mechanism depleted or sampling attempts exhausted.
    FallbackDepleted = 2,
    /// Randomness oracle has not been initialized yet.
    NotInitialized = 3,
    /// Randomness oracle has already been initialized.
    AlreadyInitialized = 4,
    /// Caller is not authorized to perform this oracle action.
    Unauthorized = 5,
    /// Oracle configuration parameters (quorum, windows, contributors) are invalid.
    InvalidConfig = 6,
    /// Adding contributor would exceed [`MAX_ORACLE_CONTRIBUTORS`].
    TooManyContributors = 7,
    /// Target contributor is not registered in the oracle set.
    ContributorNotFound = 8,
    /// No entropy round exists for the given `round_id`.
    RoundNotFound = 9,
    /// Operation is not allowed in the round's current lifecycle state.
    InvalidRoundState = 10,
    /// Commit or reveal timestamp window is closed or not yet open.
    WindowClosed = 11,
    /// Contributor already submitted a commitment or reveal for this round.
    DuplicateSubmission = 12,
    /// Revealed secret and salt do not match the committed SHA-256 hash.
    CommitmentMismatch = 13,
    /// Reveal quorum was not met before the reveal deadline expired.
    QuorumNotMet = 14,
    /// Supplied range, basis-point chance, or weight table is invalid.
    InvalidRange = 15,
    /// Randomness `(seed, domain, nonce)` tuple has already been consumed.
    ReplayDetected = 16,
}

impl crate::error_standard::StandardContractError for OracleError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::SeedInvalid
            | Self::InvalidConfig
            | Self::CommitmentMismatch
            | Self::InvalidRange => (ErrorKind::Validation, false),
            Self::FallbackDepleted | Self::TooManyContributors => (ErrorKind::ResourceLimit, false),
            Self::NotInitialized | Self::ContributorNotFound | Self::RoundNotFound => {
                (ErrorKind::NotFound, false)
            }
            Self::AlreadyInitialized
            | Self::InvalidRoundState
            | Self::DuplicateSubmission
            | Self::ReplayDetected => (ErrorKind::Conflict, false),
            Self::Unauthorized => (ErrorKind::Authorization, false),
            Self::WindowClosed | Self::QuorumNotMet => (ErrorKind::Validation, true),
        };
        crate::error_standard::ErrorDescriptor {
            module: "randomness_oracle",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Data Types ───────────────────────────────────────────────────────────

/// Configuration governing multi-source commit-reveal entropy rounds.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct RngOracleConfig {
    /// Administrator allowed to manage oracle contributors.
    pub admin: Address,
    /// Minimum number of valid reveals needed to finalize a round.
    pub quorum: u32,
    /// Commit phase window length in seconds.
    pub commit_window_secs: u64,
    /// Reveal phase window length in seconds following commit deadline.
    pub reveal_window_secs: u64,
}

/// Lifecycle status of a commit-reveal entropy round.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[contracttype]
#[repr(u32)]
pub enum RoundStatus {
    /// Accepting sealed commitments from registered contributors.
    Committing = 0,
    /// Accepting secret reveals matching prior commitments.
    Revealing = 1,
    /// Finalized with a verifiable mixed seed and persisted audit record.
    Finalized = 2,
    /// Expired without meeting reveal quorum.
    Expired = 3,
}

/// On-chain state of a multi-source commit-reveal entropy round.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct EntropyRound {
    /// Unique monotonically increasing round identifier.
    pub round_id: u64,
    /// Domain purpose symbol (e.g. `"loot"`, `"nebula"`, `"vault"`).
    pub purpose: Symbol,
    /// Account that initiated the round.
    pub requester: Address,
    /// Ledger timestamp after which new commitments are rejected.
    pub commit_deadline: u64,
    /// Ledger timestamp after which new reveals are rejected.
    pub reveal_deadline: u64,
    /// Quorum snapshot enforced for this round.
    pub quorum: u32,
    /// Number of commitments received so far.
    pub commit_count: u32,
    /// Number of verified reveals received so far.
    pub reveal_count: u32,
    /// Current round lifecycle state.
    pub status: RoundStatus,
    /// Final mixed 32-byte seed (all zeros until finalized).
    pub final_seed: BytesN<32>,
    /// Ledger timestamp when the round finalized (0 until finalized).
    pub finalized_at: u64,
}

/// Stored commitment record for an oracle contributor in a specific round.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct OracleCommitment {
    /// Contributor address.
    pub contributor: Address,
    /// SHA-256 commitment hash binding `(round_id, contributor, secret, salt)`.
    pub commitment: BytesN<32>,
    /// Ledger timestamp when committed.
    pub committed_at: u64,
    /// Whether the contributor has validly revealed.
    pub revealed: bool,
}

/// Stored verified reveal payload for fairness auditing.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct OracleReveal {
    /// Contributor's 32-byte entropy secret.
    pub secret: BytesN<32>,
    /// Contributor's 32-byte blinding salt.
    pub salt: BytesN<32>,
}

/// Immutable audit trail entry persisted whenever an entropy round finalizes.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct RandomnessAuditEntry {
    /// Sequential 1-based audit entry identifier.
    pub audit_id: u64,
    /// Associated entropy round identifier.
    pub round_id: u64,
    /// Domain purpose symbol of the round.
    pub purpose: Symbol,
    /// Final mixed 32-byte verifiable seed.
    pub seed: BytesN<32>,
    /// Number of verified oracle contributors mixed into the seed.
    pub contributor_count: u32,
    /// Ledger sequence number at finalization.
    pub ledger_sequence: u32,
    /// Ledger timestamp at finalization.
    pub timestamp: u64,
}

// ─── Internal Helpers ─────────────────────────────────────────────────────

/// Check if a `BytesN<32>` is all zeros.
fn is_zero_seed(seed: &BytesN<32>) -> bool {
    let raw = seed.to_array();
    for b in raw {
        if b != 0 {
            return false;
        }
    }
    true
}

fn require_oracle_config(env: &Env) -> Result<RngOracleConfig, OracleError> {
    env.storage()
        .instance()
        .get(&OracleKey::RngConfig)
        .ok_or(OracleError::NotInitialized)
}

fn require_oracle_admin(env: &Env, admin: &Address) -> Result<RngOracleConfig, OracleError> {
    admin.require_auth();
    let cfg = require_oracle_config(env)?;
    if cfg.admin != *admin {
        return Err(OracleError::Unauthorized);
    }
    Ok(cfg)
}

fn is_registered_contributor(contributors: &Vec<Address>, target: &Address) -> bool {
    for i in 0..contributors.len() {
        if let Some(addr) = contributors.get(i) {
            if addr == *target {
                return true;
            }
        }
    }
    false
}

fn append_to_entropy_pool(env: &Env, seed: &BytesN<32>) {
    let pool: Vec<BytesN<32>> = env
        .storage()
        .instance()
        .get(&OracleKey::EntropyPool)
        .unwrap_or_else(|| Vec::new(env));

    let mut new_pool = Vec::new(env);
    let start = if pool.len() >= MAX_ENTROPY_POOL_SIZE {
        pool.len() - MAX_ENTROPY_POOL_SIZE + 1
    } else {
        0
    };
    for i in start..pool.len() {
        if let Some(s) = pool.get(i) {
            new_pool.push_back(s);
        }
    }
    new_pool.push_back(seed.clone());

    env.storage()
        .instance()
        .set(&OracleKey::EntropyPool, &new_pool);
    env.storage()
        .instance()
        .set(&OracleKey::PreviousHash, seed);
}

fn append_ledger_entropy(env: &Env, input: &mut Bytes) {
    input.append(&Bytes::from_slice(
        env,
        &env.ledger().sequence().to_be_bytes(),
    ));
    input.append(&Bytes::from_slice(
        env,
        &env.ledger().timestamp().to_be_bytes(),
    ));
    let network_bytes: Bytes = env.ledger().network_id().into();
    input.append(&network_bytes);

    let pool: Vec<BytesN<32>> = env
        .storage()
        .instance()
        .get(&OracleKey::EntropyPool)
        .unwrap_or_else(|| Vec::new(env));

    for i in 0..pool.len() {
        if let Some(prev_seed) = pool.get(i) {
            let prev_bytes: Bytes = prev_seed.into();
            input.append(&prev_bytes);
        }
    }
}

fn record_audit_entry(
    env: &Env,
    round_id: u64,
    purpose: Symbol,
    seed: BytesN<32>,
    contributor_count: u32,
) -> u64 {
    let next_id: u64 = env
        .storage()
        .persistent()
        .get::<OracleKey, u64>(&OracleKey::RngAuditCount)
        .unwrap_or(0)
        .saturating_add(1);

    let entry = RandomnessAuditEntry {
        audit_id: next_id,
        round_id,
        purpose,
        seed,
        contributor_count,
        ledger_sequence: env.ledger().sequence(),
        timestamp: env.ledger().timestamp(),
    };

    env.storage()
        .persistent()
        .set(&OracleKey::RngAuditEntry(next_id), &entry);
    env.storage()
        .persistent()
        .set(&OracleKey::RngAuditCount, &next_id);

    next_id
}

// ─── Legacy Hybrid Ledger Entropy API ─────────────────────────────────────

/// Generate a hybrid random seed by combining ledger sequence, timestamp,
/// network ID, and the rolling entropy pool via SHA-256.
///
/// The seed is constructed as:
/// ```text
/// SHA-256(ledger_sequence || timestamp || network_id || entropy_pool)
/// ```
///
/// Updates the rolling entropy pool, stores `PreviousHash` for fallback,
/// and emits `("rng", "seed")`.
pub fn request_random_seed(env: &Env) -> BytesN<32> {
    let mut input = Bytes::new(env);
    append_ledger_entropy(env, &mut input);

    let seed: BytesN<32> = env.crypto().sha256(&input).into();
    append_to_entropy_pool(env, &seed);

    env.events()
        .publish((symbol_short!("rng"), symbol_short!("seed")), seed.clone());

    seed
}

/// Validate a seed and fall back to the previous block hash if invalid.
///
/// A seed is considered invalid if it is all zeros.
/// Returns `Ok(seed)` if valid, or falls back to the stored previous hash.
/// If no fallback is available, returns [`OracleError::SeedInvalid`].
pub fn verify_and_fallback(env: &Env, seed: &BytesN<32>) -> Result<BytesN<32>, OracleError> {
    if is_zero_seed(seed) {
        if let Some(fallback) = get_fallback_seed(env) {
            env.events().publish(
                (symbol_short!("rng"), symbol_short!("fallbck")),
                fallback.clone(),
            );
            Ok(fallback)
        } else {
            Err(OracleError::SeedInvalid)
        }
    } else {
        Ok(seed.clone())
    }
}

/// Get the best available fallback seed (tries previous hash, then entropy pool).
pub fn get_fallback_seed(env: &Env) -> Option<BytesN<32>> {
    if let Some(prev) = env
        .storage()
        .instance()
        .get::<OracleKey, BytesN<32>>(&OracleKey::PreviousHash)
    {
        return Some(prev);
    }

    let pool: Vec<BytesN<32>> = env
        .storage()
        .instance()
        .get(&OracleKey::EntropyPool)
        .unwrap_or_else(|| Vec::new(env));

    if pool.len() > 0 {
        pool.get(0)
    } else {
        None
    }
}

/// Get the current rolling entropy pool.
pub fn get_entropy_pool(env: &Env) -> Vec<BytesN<32>> {
    env.storage()
        .instance()
        .get(&OracleKey::EntropyPool)
        .unwrap_or_else(|| Vec::new(env))
}

// ─── Multi-Source Commit-Reveal Oracle Administration ─────────────────────

/// Initialize the multi-source commit-reveal randomness oracle.
///
/// Validates non-empty unique `contributors` (`<= MAX_ORACLE_CONTRIBUTORS`),
/// `1 <= quorum <= contributors.len()`, and bounded commit/reveal windows.
pub fn init_randomness_oracle(
    env: &Env,
    admin: &Address,
    contributors: Vec<Address>,
    quorum: u32,
    commit_window_secs: u64,
    reveal_window_secs: u64,
) -> Result<(), OracleError> {
    admin.require_auth();

    if env.storage().instance().has(&OracleKey::RngConfig) {
        return Err(OracleError::AlreadyInitialized);
    }

    if contributors.len() == 0
        || quorum == 0
        || quorum > contributors.len()
        || commit_window_secs == 0
        || commit_window_secs > MAX_WINDOW_SECS
        || reveal_window_secs == 0
        || reveal_window_secs > MAX_WINDOW_SECS
    {
        return Err(OracleError::InvalidConfig);
    }

    if contributors.len() > MAX_ORACLE_CONTRIBUTORS {
        return Err(OracleError::TooManyContributors);
    }

    let mut unique = Vec::new(env);
    for i in 0..contributors.len() {
        if let Some(addr) = contributors.get(i) {
            if is_registered_contributor(&unique, &addr) {
                return Err(OracleError::DuplicateSubmission);
            }
            unique.push_back(addr);
        }
    }

    let config = RngOracleConfig {
        admin: admin.clone(),
        quorum,
        commit_window_secs,
        reveal_window_secs,
    };

    env.storage().instance().set(&OracleKey::RngConfig, &config);
    env.storage()
        .instance()
        .set(&OracleKey::RngContributors, &unique);
    env.storage()
        .persistent()
        .set(&OracleKey::RngRoundCounter, &0u64);

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("init")),
        (admin.clone(), unique.len(), quorum),
    );

    Ok(())
}

/// Register an additional authorized oracle contributor. Admin-only.
pub fn add_oracle_contributor(
    env: &Env,
    admin: &Address,
    contributor: &Address,
) -> Result<(), OracleError> {
    let _ = require_oracle_admin(env, admin)?;

    let mut contributors = get_oracle_contributors(env);
    if is_registered_contributor(&contributors, contributor) {
        return Err(OracleError::DuplicateSubmission);
    }
    if contributors.len() >= MAX_ORACLE_CONTRIBUTORS {
        return Err(OracleError::TooManyContributors);
    }

    contributors.push_back(contributor.clone());
    env.storage()
        .instance()
        .set(&OracleKey::RngContributors, &contributors);
    Ok(())
}

/// Remove an oracle contributor while preserving `contributors.len() >= quorum`.
/// Admin-only.
pub fn remove_oracle_contributor(
    env: &Env,
    admin: &Address,
    contributor: &Address,
) -> Result<(), OracleError> {
    let cfg = require_oracle_admin(env, admin)?;
    let contributors = get_oracle_contributors(env);

    let mut kept = Vec::new(env);
    let mut removed = false;
    for i in 0..contributors.len() {
        if let Some(addr) = contributors.get(i) {
            if addr == *contributor {
                removed = true;
            } else {
                kept.push_back(addr);
            }
        }
    }

    if !removed {
        return Err(OracleError::ContributorNotFound);
    }
    if kept.len() < cfg.quorum {
        return Err(OracleError::InvalidConfig);
    }

    env.storage()
        .instance()
        .set(&OracleKey::RngContributors, &kept);
    Ok(())
}

/// Return the ordered list of registered oracle contributors.
pub fn get_oracle_contributors(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&OracleKey::RngContributors)
        .unwrap_or_else(|| Vec::new(env))
}

/// Return the active [`RngOracleConfig`].
pub fn get_oracle_config(env: &Env) -> Result<RngOracleConfig, OracleError> {
    require_oracle_config(env)
}

// ─── Commit-Reveal Entropy Protocol ───────────────────────────────────────

/// Compute the domain-separated SHA-256 commitment binding `round_id`,
/// `contributor`, `secret`, and `salt`.
pub fn compute_commitment(
    env: &Env,
    round_id: u64,
    contributor: &Address,
    secret: &BytesN<32>,
    salt: &BytesN<32>,
) -> BytesN<32> {
    let mut input = Bytes::from_slice(env, b"rng_commit_v1");
    input.append(&Bytes::from_slice(env, &round_id.to_be_bytes()));
    input.append(&contributor.clone().to_xdr(env));
    let secret_bytes: Bytes = secret.clone().into();
    input.append(&secret_bytes);
    let salt_bytes: Bytes = salt.clone().into();
    input.append(&salt_bytes);
    env.crypto().sha256(&input).into()
}

/// Verify that `(secret, salt)` matches `expected` commitment for
/// `(round_id, contributor)`.
pub fn verify_commitment(
    env: &Env,
    round_id: u64,
    contributor: &Address,
    secret: &BytesN<32>,
    salt: &BytesN<32>,
    expected: &BytesN<32>,
) -> bool {
    compute_commitment(env, round_id, contributor, secret, salt) == *expected
}

/// Start a new commit-reveal entropy round for `purpose`.
pub fn start_entropy_round(
    env: &Env,
    requester: &Address,
    purpose: Symbol,
) -> Result<u64, OracleError> {
    requester.require_auth();
    let cfg = require_oracle_config(env)?;

    let next_id: u64 = env
        .storage()
        .persistent()
        .get::<OracleKey, u64>(&OracleKey::RngRoundCounter)
        .unwrap_or(0)
        .saturating_add(1);

    let now = env.ledger().timestamp();
    let commit_deadline = now.saturating_add(cfg.commit_window_secs);
    let reveal_deadline = commit_deadline.saturating_add(cfg.reveal_window_secs);

    let round = EntropyRound {
        round_id: next_id,
        purpose: purpose.clone(),
        requester: requester.clone(),
        commit_deadline,
        reveal_deadline,
        quorum: cfg.quorum,
        commit_count: 0,
        reveal_count: 0,
        status: RoundStatus::Committing,
        final_seed: BytesN::from_array(env, &[0u8; 32]),
        finalized_at: 0,
    };

    env.storage()
        .persistent()
        .set(&OracleKey::RngRoundCounter, &next_id);
    env.storage()
        .persistent()
        .set(&OracleKey::RngRound(next_id), &round);

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("round")),
        (next_id, purpose, commit_deadline, reveal_deadline),
    );

    Ok(next_id)
}

/// Submit a sealed commitment for an active entropy round.
///
/// Enforces registered contributor authorization, active commit window,
/// non-zero commitment hash, and single submission per contributor.
pub fn commit_entropy(
    env: &Env,
    contributor: &Address,
    round_id: u64,
    commitment: BytesN<32>,
) -> Result<(), OracleError> {
    contributor.require_auth();
    let _ = require_oracle_config(env)?;

    let contributors = get_oracle_contributors(env);
    if !is_registered_contributor(&contributors, contributor) {
        return Err(OracleError::Unauthorized);
    }

    if is_zero_seed(&commitment) {
        return Err(OracleError::SeedInvalid);
    }

    let round_key = OracleKey::RngRound(round_id);
    let mut round: EntropyRound = env
        .storage()
        .persistent()
        .get(&round_key)
        .ok_or(OracleError::RoundNotFound)?;

    if round.status != RoundStatus::Committing {
        return Err(OracleError::InvalidRoundState);
    }

    let now = env.ledger().timestamp();
    if now > round.commit_deadline {
        return Err(OracleError::WindowClosed);
    }

    let commit_key = OracleKey::RngCommit(round_id, contributor.clone());
    if env.storage().persistent().has(&commit_key) {
        return Err(OracleError::DuplicateSubmission);
    }

    let record = OracleCommitment {
        contributor: contributor.clone(),
        commitment: commitment.clone(),
        committed_at: now,
        revealed: false,
    };

    env.storage().persistent().set(&commit_key, &record);
    round.commit_count = round.commit_count.saturating_add(1);
    if round.commit_count >= contributors.len() {
        round.status = RoundStatus::Revealing;
    }
    env.storage().persistent().set(&round_key, &round);

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("commit")),
        (round_id, contributor.clone(), commitment),
    );

    Ok(())
}

/// Reveal the contributor's `(secret, salt)` matching their sealed commitment.
///
/// Reveals open as soon as the commit deadline passes or all registered
/// contributors have committed, and close at `round.reveal_deadline`.
pub fn reveal_entropy(
    env: &Env,
    contributor: &Address,
    round_id: u64,
    secret: BytesN<32>,
    salt: BytesN<32>,
) -> Result<(), OracleError> {
    contributor.require_auth();
    let _ = require_oracle_config(env)?;

    if is_zero_seed(&secret) {
        return Err(OracleError::SeedInvalid);
    }

    let round_key = OracleKey::RngRound(round_id);
    let mut round: EntropyRound = env
        .storage()
        .persistent()
        .get(&round_key)
        .ok_or(OracleError::RoundNotFound)?;

    if !matches!(round.status, RoundStatus::Committing | RoundStatus::Revealing) {
        return Err(OracleError::InvalidRoundState);
    }

    let contributors = get_oracle_contributors(env);
    let now = env.ledger().timestamp();
    let all_committed = round.commit_count >= contributors.len();
    if (!all_committed && now <= round.commit_deadline) || now > round.reveal_deadline {
        return Err(OracleError::WindowClosed);
    }

    let commit_key = OracleKey::RngCommit(round_id, contributor.clone());
    let mut record: OracleCommitment = env
        .storage()
        .persistent()
        .get(&commit_key)
        .ok_or(OracleError::Unauthorized)?;

    if record.revealed {
        return Err(OracleError::DuplicateSubmission);
    }

    if !verify_commitment(env, round_id, contributor, &secret, &salt, &record.commitment) {
        return Err(OracleError::CommitmentMismatch);
    }

    record.revealed = true;
    env.storage().persistent().set(&commit_key, &record);
    env.storage().persistent().set(
        &OracleKey::RngReveal(round_id, contributor.clone()),
        &OracleReveal { secret, salt },
    );

    round.status = RoundStatus::Revealing;
    round.reveal_count = round.reveal_count.saturating_add(1);
    env.storage().persistent().set(&round_key, &round);

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("reveal")),
        (round_id, contributor.clone(), round.reveal_count),
    );

    Ok(())
}

/// Finalize a commit-reveal entropy round, mixing all verified oracle reveals
/// with ledger entropy and the rolling entropy pool via SHA-256.
///
/// Persists an immutable [`RandomnessAuditEntry`] and emits `("rng", "final")`.
/// If the reveal deadline has passed without meeting quorum, marks the round
/// [`RoundStatus::Expired`] and returns [`OracleError::QuorumNotMet`].
pub fn finalize_entropy_round(env: &Env, round_id: u64) -> Result<BytesN<32>, OracleError> {
    let _ = require_oracle_config(env)?;
    let contributors = get_oracle_contributors(env);

    let round_key = OracleKey::RngRound(round_id);
    let mut round: EntropyRound = env
        .storage()
        .persistent()
        .get(&round_key)
        .ok_or(OracleError::RoundNotFound)?;

    if !matches!(round.status, RoundStatus::Committing | RoundStatus::Revealing) {
        return Err(OracleError::InvalidRoundState);
    }

    let now = env.ledger().timestamp();
    let commit_closed = now > round.commit_deadline || round.commit_count >= contributors.len();
    if !commit_closed {
        return Err(OracleError::InvalidRoundState);
    }

    if round.reveal_count < round.quorum {
        if now > round.reveal_deadline {
            round.status = RoundStatus::Expired;
            env.storage().persistent().set(&round_key, &round);
            env.events()
                .publish((symbol_short!("rng"), symbol_short!("expired")), round_id);
        }
        return Err(OracleError::QuorumNotMet);
    }

    // Mix domain separator, round metadata, all revealed secrets in deterministic
    // contributor order, and ledger/pool entropy via SHA-256.
    let mut input = Bytes::from_slice(env, b"rng_round_final_v1");
    input.append(&Bytes::from_slice(env, &round_id.to_be_bytes()));
    input.append(&round.purpose.clone().to_xdr(env));

    for i in 0..contributors.len() {
        if let Some(addr) = contributors.get(i) {
            if let Some(reveal) = env
                .storage()
                .persistent()
                .get::<OracleKey, OracleReveal>(&OracleKey::RngReveal(round_id, addr.clone()))
            {
                let s_bytes: Bytes = reveal.secret.into();
                let salt_bytes: Bytes = reveal.salt.into();
                input.append(&addr.to_xdr(env));
                input.append(&s_bytes);
                input.append(&salt_bytes);
            }
        }
    }

    append_ledger_entropy(env, &mut input);
    let final_seed: BytesN<32> = env.crypto().sha256(&input).into();

    append_to_entropy_pool(env, &final_seed);

    round.status = RoundStatus::Finalized;
    round.final_seed = final_seed.clone();
    round.finalized_at = now;
    env.storage().persistent().set(&round_key, &round);

    let audit_id = record_audit_entry(
        env,
        round_id,
        round.purpose,
        final_seed.clone(),
        round.reveal_count,
    );

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("final")),
        (round_id, final_seed.clone(), round.reveal_count, audit_id),
    );

    Ok(final_seed)
}

/// Fetch an [`EntropyRound`] by its identifier.
pub fn get_entropy_round(env: &Env, round_id: u64) -> Result<EntropyRound, OracleError> {
    env.storage()
        .persistent()
        .get(&OracleKey::RngRound(round_id))
        .ok_or(OracleError::RoundNotFound)
}

// ─── Replay Protection ────────────────────────────────────────────────────

/// Derive a single-use domain-separated seed for `(seed, domain, nonce)`.
///
/// Persists a replay marker so any subsequent call with the same tuple fails
/// deterministically with [`OracleError::ReplayDetected`].
pub fn consume_randomness_nonce(
    env: &Env,
    seed: &BytesN<32>,
    domain: Symbol,
    nonce: u64,
) -> Result<BytesN<32>, OracleError> {
    if is_zero_seed(seed) {
        return Err(OracleError::SeedInvalid);
    }

    let mut nonce_input = Bytes::from_slice(env, b"rng_nonce_v1");
    let seed_bytes: Bytes = seed.clone().into();
    nonce_input.append(&seed_bytes);
    nonce_input.append(&domain.clone().to_xdr(env));
    nonce_input.append(&Bytes::from_slice(env, &nonce.to_be_bytes()));

    let nonce_hash: BytesN<32> = env.crypto().sha256(&nonce_input).into();
    let marker_key = OracleKey::RngUsedNonce(nonce_hash.clone());
    if env.storage().persistent().has(&marker_key) {
        return Err(OracleError::ReplayDetected);
    }
    env.storage().persistent().set(&marker_key, &true);

    let mut derive_input = Bytes::from_slice(env, b"rng_derived_v1");
    let hash_bytes: Bytes = nonce_hash.clone().into();
    derive_input.append(&hash_bytes);
    let derived: BytesN<32> = env.crypto().sha256(&derive_input).into();

    env.events().publish(
        (symbol_short!("rng"), symbol_short!("nonce")),
        (domain, nonce, nonce_hash),
    );

    Ok(derived)
}

// ─── Unbiased Fairness & Game Mechanics Helpers ───────────────────────────

/// Derive a uniformly distributed `u64` in `[0, upper_bound)` using SHA-256
/// counter-mode rejection sampling to eliminate modulo bias.
pub fn derive_unbiased_u64(
    env: &Env,
    seed: &BytesN<32>,
    salt: u64,
    upper_bound: u64,
) -> Result<u64, OracleError> {
    if is_zero_seed(seed) {
        return Err(OracleError::SeedInvalid);
    }
    if upper_bound == 0 {
        return Err(OracleError::InvalidRange);
    }
    if upper_bound == 1 {
        return Ok(0);
    }

    // threshold = 2^64 mod upper_bound = (u64::MAX - upper_bound + 1) % upper_bound.
    // Every value in [threshold, u64::MAX] maps uniformly across 0..upper_bound.
    let threshold = (u64::MAX - upper_bound + 1) % upper_bound;
    let seed_bytes: Bytes = seed.clone().into();
    let salt_bytes = Bytes::from_slice(env, &salt.to_be_bytes());

    for counter in 0..MAX_REJECTION_ATTEMPTS {
        let mut input = Bytes::from_slice(env, b"rng_unbiased_v1");
        input.append(&seed_bytes);
        input.append(&salt_bytes);
        input.append(&Bytes::from_slice(env, &counter.to_be_bytes()));

        let digest = env.crypto().sha256(&input).to_array();
        let candidate = u64::from_be_bytes([
            digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7],
        ]);
        if candidate >= threshold {
            return Ok(candidate % upper_bound);
        }
    }

    Err(OracleError::FallbackDepleted)
}

/// Derive a uniformly distributed integer in the inclusive range `[min, max_inclusive]`.
pub fn derive_range(
    env: &Env,
    seed: &BytesN<32>,
    salt: u64,
    min: u64,
    max_inclusive: u64,
) -> Result<u64, OracleError> {
    if is_zero_seed(seed) {
        return Err(OracleError::SeedInvalid);
    }
    if min > max_inclusive {
        return Err(OracleError::InvalidRange);
    }
    if min == max_inclusive {
        return Ok(min);
    }

    let span = max_inclusive - min;
    if span == u64::MAX {
        let mut input = Bytes::from_slice(env, b"rng_full64_v1");
        let seed_bytes: Bytes = seed.clone().into();
        input.append(&seed_bytes);
        input.append(&Bytes::from_slice(env, &salt.to_be_bytes()));
        let digest = env.crypto().sha256(&input).to_array();
        return Ok(u64::from_be_bytes([
            digest[0], digest[1], digest[2], digest[3], digest[4], digest[5], digest[6], digest[7],
        ]));
    }

    let offset = derive_unbiased_u64(env, seed, salt, span + 1)?;
    Ok(min + offset)
}

/// Evaluate an unbiased probability roll where `chance_bps` is in `0..=10_000`
/// (basis points; e.g. `2_500` = 25.00% success probability).
pub fn roll_bps(
    env: &Env,
    seed: &BytesN<32>,
    salt: u64,
    chance_bps: u32,
) -> Result<bool, OracleError> {
    if is_zero_seed(seed) {
        return Err(OracleError::SeedInvalid);
    }
    if chance_bps > BPS_DENOMINATOR {
        return Err(OracleError::InvalidRange);
    }
    if chance_bps == 0 {
        return Ok(false);
    }
    if chance_bps == BPS_DENOMINATOR {
        return Ok(true);
    }

    let roll = derive_unbiased_u64(env, seed, salt, u64::from(BPS_DENOMINATOR))?;
    Ok(roll < u64::from(chance_bps))
}

/// Select an index from a weighted probability table without modulo bias.
///
/// Useful for loot table drops, rarity tier rolls, and anomaly spawning.
pub fn select_weighted_index(
    env: &Env,
    seed: &BytesN<32>,
    salt: u64,
    weights: &Vec<u32>,
) -> Result<u32, OracleError> {
    if is_zero_seed(seed) {
        return Err(OracleError::SeedInvalid);
    }
    if weights.len() == 0 {
        return Err(OracleError::InvalidRange);
    }

    let mut total: u64 = 0;
    for i in 0..weights.len() {
        let w = weights.get(i).unwrap_or(0);
        total = total
            .checked_add(u64::from(w))
            .ok_or(OracleError::InvalidRange)?;
    }
    if total == 0 {
        return Err(OracleError::InvalidRange);
    }

    let roll = derive_unbiased_u64(env, seed, salt, total)?;
    let mut cumulative: u64 = 0;
    for i in 0..weights.len() {
        let w = u64::from(weights.get(i).unwrap_or(0));
        cumulative = cumulative.saturating_add(w);
        if roll < cumulative {
            return Ok(i);
        }
    }

    Err(OracleError::FallbackDepleted)
}

// ─── Audit Trail & Fairness Verification ──────────────────────────────────

/// Retrieve a persisted [`RandomnessAuditEntry`] by 1-based `audit_id`.
pub fn get_audit_entry(env: &Env, audit_id: u64) -> Option<RandomnessAuditEntry> {
    env.storage()
        .persistent()
        .get(&OracleKey::RngAuditEntry(audit_id))
}

/// Return the total number of persisted randomness audit trail entries.
pub fn get_audit_count(env: &Env) -> u64 {
    env.storage()
        .persistent()
        .get(&OracleKey::RngAuditCount)
        .unwrap_or(0)
}

/// Independently verify that a finalized round met quorum, produced a non-zero
/// seed, and that every recorded reveal cryptographically matches its sealed
/// commitment.
pub fn verify_round_fairness(env: &Env, round_id: u64) -> Result<bool, OracleError> {
    let round = get_entropy_round(env, round_id)?;
    if round.status != RoundStatus::Finalized {
        return Err(OracleError::InvalidRoundState);
    }
    if is_zero_seed(&round.final_seed) || round.reveal_count < round.quorum {
        return Ok(false);
    }

    let contributors = get_oracle_contributors(env);
    let mut verified_reveals: u32 = 0;
    for i in 0..contributors.len() {
        if let Some(addr) = contributors.get(i) {
            let commit_key = OracleKey::RngCommit(round_id, addr.clone());
            let reveal_key = OracleKey::RngReveal(round_id, addr.clone());
            if let (Some(commit), Some(reveal)) = (
                env.storage()
                    .persistent()
                    .get::<OracleKey, OracleCommitment>(&commit_key),
                env.storage()
                    .persistent()
                    .get::<OracleKey, OracleReveal>(&reveal_key),
            ) {
                if !commit.revealed
                    || !verify_commitment(
                        env,
                        round_id,
                        &addr,
                        &reveal.secret,
                        &reveal.salt,
                        &commit.commitment,
                    )
                {
                    return Ok(false);
                }
                verified_reveals = verified_reveals.saturating_add(1);
            }
        }
    }

    Ok(verified_reveals == round.reveal_count && verified_reveals >= round.quorum)
}

// ─── Tests ─────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{contract, Env, Vec};

    #[contract]
    struct OracleTestContract;

    fn setup_env(timestamp: u64) -> (Env, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| {
            li.timestamp = timestamp;
            li.sequence_number = 500;
            li.min_temp_entry_ttl = 100;
            li.min_persistent_entry_ttl = 1_000;
            li.max_entry_ttl = 10_000;
        });
        let contract_id = env.register(OracleTestContract, ());
        (env, contract_id)
    }

    #[test]
    fn commit_reveal_round_finalizes_and_records_audit_trail() {
        let (env, id) = setup_env(1_700_000_000);
        let admin = Address::generate(&env);
        let oracle_a = Address::generate(&env);
        let oracle_b = Address::generate(&env);
        let requester = Address::generate(&env);

        env.as_contract(&id, || {
            let mut contributors = Vec::new(&env);
            contributors.push_back(oracle_a.clone());
            contributors.push_back(oracle_b.clone());

            init_randomness_oracle(&env, &admin, contributors, 2, 60, 60).unwrap();
            let round_id = start_entropy_round(&env, &requester, symbol_short!("loot")).unwrap();
            assert_eq!(round_id, 1);

            let secret_a = BytesN::from_array(&env, &[11u8; 32]);
            let salt_a = BytesN::from_array(&env, &[21u8; 32]);
            let commit_a = compute_commitment(&env, round_id, &oracle_a, &secret_a, &salt_a);

            let secret_b = BytesN::from_array(&env, &[12u8; 32]);
            let salt_b = BytesN::from_array(&env, &[22u8; 32]);
            let commit_b = compute_commitment(&env, round_id, &oracle_b, &secret_b, &salt_b);

            commit_entropy(&env, &oracle_a, round_id, commit_a).unwrap();
            commit_entropy(&env, &oracle_b, round_id, commit_b).unwrap();

            // Wrong secret fails binding verification.
            let bad_secret = BytesN::from_array(&env, &[99u8; 32]);
            assert_eq!(
                reveal_entropy(&env, &oracle_a, round_id, bad_secret, salt_a.clone()),
                Err(OracleError::CommitmentMismatch)
            );

            // Valid reveals succeed.
            reveal_entropy(&env, &oracle_a, round_id, secret_a, salt_a).unwrap();
            reveal_entropy(&env, &oracle_b, round_id, secret_b, salt_b).unwrap();

            let seed = finalize_entropy_round(&env, round_id).unwrap();
            assert!(!is_zero_seed(&seed));
            assert_eq!(get_audit_count(&env), 1);

            let audit = get_audit_entry(&env, 1).unwrap();
            assert_eq!(audit.round_id, round_id);
            assert_eq!(audit.seed, seed);
            assert_eq!(audit.contributor_count, 2);
            assert!(verify_round_fairness(&env, round_id).unwrap());
        });
    }

    #[test]
    fn round_expires_when_quorum_not_met_after_deadline() {
        let (env, id) = setup_env(1_700_000_000);
        let admin = Address::generate(&env);
        let oracle_a = Address::generate(&env);
        let oracle_b = Address::generate(&env);

        env.as_contract(&id, || {
            let mut contributors = Vec::new(&env);
            contributors.push_back(oracle_a.clone());
            contributors.push_back(oracle_b);
            init_randomness_oracle(&env, &admin, contributors, 2, 60, 60).unwrap();

            let round_id = start_entropy_round(&env, &admin, symbol_short!("vault")).unwrap();
            let secret = BytesN::from_array(&env, &[3u8; 32]);
            let salt = BytesN::from_array(&env, &[4u8; 32]);
            let commit = compute_commitment(&env, round_id, &oracle_a, &secret, &salt);
            commit_entropy(&env, &oracle_a, round_id, commit).unwrap();

            // Advance past reveal deadline without second reveal.
            env.ledger().with_mut(|li| {
                li.timestamp = 1_700_000_200;
            });

            assert_eq!(
                finalize_entropy_round(&env, round_id),
                Err(OracleError::QuorumNotMet)
            );
            let round = get_entropy_round(&env, round_id).unwrap();
            assert_eq!(round.status, RoundStatus::Expired);
        });
    }

    #[test]
    fn replay_protection_blocks_duplicate_nonce() {
        let (env, id) = setup_env(1_700_000_000);
        env.as_contract(&id, || {
            let seed = request_random_seed(&env);
            let first = consume_randomness_nonce(&env, &seed, symbol_short!("loot"), 1).unwrap();
            assert!(!is_zero_seed(&first));

            // Reusing the exact same (seed, domain, nonce) must fail.
            assert_eq!(
                consume_randomness_nonce(&env, &seed, symbol_short!("loot"), 1),
                Err(OracleError::ReplayDetected)
            );

            // Different nonce produces a distinct derived seed.
            let second = consume_randomness_nonce(&env, &seed, symbol_short!("loot"), 2).unwrap();
            assert_ne!(first, second);
        });
    }

    #[test]
    fn unbiased_range_bps_and_weighted_selection_helpers() {
        let (env, id) = setup_env(1_700_000_000);
        env.as_contract(&id, || {
            let seed = request_random_seed(&env);

            for salt in 0..25u64 {
                let value = derive_range(&env, &seed, salt, 10, 20).unwrap();
                assert!((10..=20).contains(&value));
            }

            assert_eq!(derive_range(&env, &seed, 1, 7, 7).unwrap(), 7);
            assert_eq!(
                derive_range(&env, &seed, 1, 20, 10),
                Err(OracleError::InvalidRange)
            );

            assert!(!roll_bps(&env, &seed, 1, 0).unwrap());
            assert!(roll_bps(&env, &seed, 1, BPS_DENOMINATOR).unwrap());
            assert_eq!(
                roll_bps(&env, &seed, 1, BPS_DENOMINATOR + 1),
                Err(OracleError::InvalidRange)
            );

            let mut weights = Vec::new(&env);
            weights.push_back(7000u32);
            weights.push_back(2500u32);
            weights.push_back(500u32);
            let idx = select_weighted_index(&env, &seed, 42, &weights).unwrap();
            assert!(idx < 3);
        });
    }

    #[test]
    fn verify_and_fallback_recovers_from_zero_seed() {
        let (env, id) = setup_env(1_700_000_000);
        env.as_contract(&id, || {
            let zero = BytesN::from_array(&env, &[0u8; 32]);
            assert_eq!(
                verify_and_fallback(&env, &zero),
                Err(OracleError::SeedInvalid)
            );

            let live = request_random_seed(&env);
            let recovered = verify_and_fallback(&env, &zero).unwrap();
            assert_eq!(recovered, live);
            assert_eq!(get_entropy_pool(&env).len(), 1);
        });
    }
}
