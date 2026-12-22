//! Dynamic gameplay difficulty scaling (#737).
//!
//! `calculate_difficulty` remains a pure level curve; the additions below
//! implement the remaining acceptance criteria without changing it:
//!
//! - **Reward balance** — `reward_multiplier_bps` decreases as level rises,
//!   offsetting the growing anomaly count so payouts do not inflate.
//! - **Dynamic adjustment** — `record_difficulty_outcome` tracks wins/losses
//!   and `calculate_adaptive_difficulty` nudges the anomaly count by at most
//!   ±10% toward a 70% target win rate.
//! - **Metrics** — per-level aggregates are persisted and emitted as events
//!   so dashboards can plot difficulty, outcomes and reward decay over time.
//!
use soroban_sdk::{contracterror, contracttype, symbol_short, Env};

/// Maximum player level.
pub const MAX_LEVEL: u32 = 100;

/// Base anomaly count at level 1.
const BASE_ANOMALY_COUNT: u32 = 5;

/// Anomaly count increment per level.
const ANOMALY_PER_LEVEL: u32 = 2;
/// Win rate the adaptive controller steers toward (70%).
pub const TARGET_WIN_RATE_BPS: u32 = 7_000;
/// Hard cap on a single adaptive adjustment (±10%).
pub const MAX_ADJUSTMENT_BPS: u32 = 1_000;
/// Divisor that turns win-rate error into basis-point adjustments.
const ADJUSTMENT_DIVISOR: u32 = 5;
/// Reward multiplier at level 1 (100%).
pub const BASE_REWARD_BPS: u32 = 10_000;
/// Reward multiplier decay per level (level 100 pays ~60% per anomaly).
const REWARD_DECAY_PER_LEVEL: u32 = 40;

#[derive(Clone)]
#[contracttype]
pub enum DifficultyKey {
    /// Base curve configuration.
    BaseCurve,
    /// Aggregate outcomes recorded for a level (module-prefixed key).
    DiffOutcomeMetrics(u32),
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum DifficultyError {
    /// Player level is invalid (0 or > 100).
    InvalidLevel = 1,
}

impl crate::error_standard::StandardContractError for DifficultyError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::InvalidLevel => (ErrorKind::Validation, false),
        };
        crate::error_standard::ErrorDescriptor {
            module: "difficulty_scaler",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

/// Rarity weight distribution for difficulty scaling.
/// Each weight is a percentage (0-100) summing to 100.
#[derive(Clone)]
#[contracttype]
pub struct RarityWeights {
    pub common: u32,
    pub uncommon: u32,
    pub rare: u32,
    pub epic: u32,
    pub legendary: u32,
}

/// Result of difficulty calculation.
#[derive(Clone)]
#[contracttype]
pub struct DifficultyResult {
    pub anomaly_count: u32,
    pub rarity_weights: RarityWeights,
    pub difficulty_multiplier: u32,
}

/// Persisted, aggregated outcome metrics for one player level.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct DifficultyMetrics {
    pub level: u32,
    pub samples: u64,
    pub wins: u64,
    pub losses: u64,
    /// Last applied anomaly-count adjustment in basis points (signed via
    /// `adjustment_is_increase` in the emitted event).
    pub last_adjustment_bps: u32,
    pub adjustment_is_increase: bool,
}

impl DifficultyMetrics {
    fn new(level: u32) -> Self {
        Self {
            level,
            samples: 0,
            wins: 0,
            losses: 0,
            last_adjustment_bps: 0,
            adjustment_is_increase: true,
        }
    }

    /// Win rate in basis points; neutral 50/50 before any outcomes exist.
    pub fn win_rate_bps(&self) -> u32 {
        if self.samples == 0 {
            return 5_000;
        }
        ((self.wins.saturating_mul(10_000)) / self.samples) as u32
    }
}

/// Calculate the difficulty scaling for a given player level.
///
/// Returns the number of anomalies and rarity distribution weights.
/// Higher levels produce more anomalies and shift rarity toward rarer tiers.
///
/// # Errors
/// Returns `DifficultyError::InvalidLevel` if level is 0 or > 100.
pub fn calculate_difficulty(
    _env: &Env,
    player_level: u32,
) -> Result<DifficultyResult, DifficultyError> {
    if player_level == 0 || player_level > MAX_LEVEL {
        return Err(DifficultyError::InvalidLevel);
    }

    // Anomaly count scales linearly with level
    let anomaly_count = BASE_ANOMALY_COUNT + (player_level - 1) * ANOMALY_PER_LEVEL;

    // Difficulty multiplier: 100 at level 1, 200 at level 100
    let difficulty_multiplier = 100 + (player_level - 1) * 100 / (MAX_LEVEL - 1);

    // Rarity weights shift toward rarer tiers at higher levels
    // At level 1:  common=60, uncommon=25, rare=10, epic=4, legendary=1
    // At level 100: common=10, uncommon=20, rare=30, epic=25, legendary=15
    let level_frac = (player_level - 1) * 100 / (MAX_LEVEL - 1); // 0..100

    let common = 60u32.saturating_sub(level_frac * 50 / 100);
    let legendary = 1 + level_frac * 14 / 100;
    let epic = 4 + level_frac * 21 / 100;
    let rare = 10 + level_frac * 20 / 100;
    // Uncommon gets the remainder to ensure sum = 100
    let uncommon = 100u32.saturating_sub(common + rare + epic + legendary);

    let rarity_weights = RarityWeights {
        common,
        uncommon,
        rare,
        epic,
        legendary,
    };

    // Difficulty is a pure calculation: no state changes, so no event is
    // emitted here. Callers that persist a difficulty tier emit their own.

    Ok(DifficultyResult {
        anomaly_count,
        rarity_weights,
        difficulty_multiplier,
    })
}

/// Reward multiplier for a level, in basis points. More anomalies at high
/// levels are intentionally offset by a lower per-anomaly payout.
pub fn reward_multiplier_bps(player_level: u32) -> u32 {
    if player_level == 0 || player_level > MAX_LEVEL {
        return BASE_REWARD_BPS;
    }
    BASE_REWARD_BPS.saturating_sub((player_level - 1) * REWARD_DECAY_PER_LEVEL)
}

/// Scale a base reward by the level's balanced multiplier.
pub fn calculate_reward(
    _env: &Env,
    player_level: u32,
    base_reward: u64,
) -> Result<u64, DifficultyError> {
    if player_level == 0 || player_level > MAX_LEVEL {
        return Err(DifficultyError::InvalidLevel);
    }
    let multiplier = reward_multiplier_bps(player_level) as u64;
    Ok(base_reward.saturating_mul(multiplier) / 10_000)
}

/// Persisted outcome metrics for `player_level` (a neutral default if unseen).
pub fn get_difficulty_metrics(
    env: &Env,
    player_level: u32,
) -> Result<DifficultyMetrics, DifficultyError> {
    if player_level == 0 || player_level > MAX_LEVEL {
        return Err(DifficultyError::InvalidLevel);
    }
    Ok(env
        .storage()
        .persistent()
        .get(&DifficultyKey::DiffOutcomeMetrics(player_level))
        .unwrap_or_else(|| DifficultyMetrics::new(player_level)))
}

/// Record a win or loss at `player_level` and recompute the adaptive
/// adjustment. Outcomes are the raw signal behind dynamic rebalancing.
pub fn record_difficulty_outcome(
    env: &Env,
    player_level: u32,
    won: bool,
) -> Result<DifficultyMetrics, DifficultyError> {
    let mut metrics = get_difficulty_metrics(env, player_level)?;
    metrics.samples = metrics.samples.saturating_add(1);
    if won {
        metrics.wins = metrics.wins.saturating_add(1);
    } else {
        metrics.losses = metrics.losses.saturating_add(1);
    }

    let win_rate = metrics.win_rate_bps();
    if win_rate > TARGET_WIN_RATE_BPS {
        metrics.adjustment_is_increase = true;
        metrics.last_adjustment_bps = core::cmp::min(
            (win_rate - TARGET_WIN_RATE_BPS) / ADJUSTMENT_DIVISOR,
            MAX_ADJUSTMENT_BPS,
        );
    } else {
        metrics.adjustment_is_increase = false;
        metrics.last_adjustment_bps = core::cmp::min(
            (TARGET_WIN_RATE_BPS - win_rate) / ADJUSTMENT_DIVISOR,
            MAX_ADJUSTMENT_BPS,
        );
    }

    env.storage()
        .persistent()
        .set(&DifficultyKey::DiffOutcomeMetrics(player_level), &metrics);
    env.events().publish(
        (symbol_short!("diff"), symbol_short!("sample")),
        (
            player_level,
            metrics.samples,
            win_rate,
            metrics.last_adjustment_bps,
        ),
    );
    Ok(metrics)
}

/// Effective difficulty after applying the recorded adaptive adjustment.
/// The long-term level curve is preserved: adjustments are bounded and the
/// anomaly count can never fall below one.
pub fn calculate_adaptive_difficulty(
    env: &Env,
    player_level: u32,
) -> Result<DifficultyResult, DifficultyError> {
    let mut result = calculate_difficulty(env, player_level)?;
    let metrics = get_difficulty_metrics(env, player_level)?;
    if metrics.samples == 0 || metrics.last_adjustment_bps == 0 {
        return Ok(result);
    }

    let factor = if metrics.adjustment_is_increase {
        10_000u32.saturating_add(metrics.last_adjustment_bps)
    } else {
        10_000u32.saturating_sub(metrics.last_adjustment_bps)
    };
    let adjusted = result.anomaly_count.saturating_mul(factor) / 10_000;
    result.anomaly_count = core::cmp::max(1, adjusted);
    Ok(result)
}

/// Apply adaptive scaling to an arbitrary base anomaly count.
pub fn apply_adaptive_scaling_to_layout(
    env: &Env,
    base_anomaly_count: u32,
    player_level: u32,
) -> Result<u32, DifficultyError> {
    let adjusted = calculate_adaptive_difficulty(env, player_level)?;
    Ok(base_anomaly_count
        .saturating_mul(adjusted.difficulty_multiplier)
        / 100)
}

/// Apply difficulty scaling to a nebula layout.
///
/// Modifies the layout's anomaly count based on the difficulty multiplier
/// for the given player level. Returns the scaled anomaly count.
pub fn apply_scaling_to_layout(
    env: &Env,
    base_anomaly_count: u32,
    player_level: u32,
) -> Result<u32, DifficultyError> {
    let result = calculate_difficulty(env, player_level)?;

    // Scale the base count by the difficulty multiplier
    let scaled = base_anomaly_count * result.difficulty_multiplier / 100;

    Ok(scaled)
}
