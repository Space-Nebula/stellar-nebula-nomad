//! User onboarding and interactive tutorial system (Issues #139, #727).
//!
//! Manages the end-to-end new-player onboarding lifecycle on-chain:
//! - Welcome flow and playstyle focus selection
//! - Interactive linear multi-step tutorial progression with configurable admin paths
//! - First-actions guidance state machine
//! - Progressive disclosure feature milestones
//! - Authenticated, anti-double-claim completion bonus reward claims

use soroban_sdk::{contracterror, contracttype, symbol_short, Address, Env, Symbol, Vec};

/// Total number of steps in the interactive onboarding tutorial.
pub const TOTAL_STEPS: u32 = 5;

/// Resource rewards credited upon completing each tutorial step (indexed by `step_id`).
pub const STEP_REWARDS: [i128; 5] = [25, 35, 50, 65, 100];

/// Bonus starter resource reward granted once upon claiming full tutorial completion.
pub const COMPLETION_BONUS_REWARD: i128 = 250;

/// Total number of guided first actions tracked by the onboarding state machine.
pub const TOTAL_FIRST_ACTIONS: u32 = 5;

/// Bitmask representing completion of all guided first actions.
pub const ALL_FIRST_ACTIONS_MASK: u32 = (1 << TOTAL_FIRST_ACTIONS) - 1;

/// Maximum valid playstyle focus identifier (`0..=3`: Explorer, Trader, Combat, Builder).
pub const MAX_FOCUS_ID: u32 = 3;

/// Progressive disclosure flag: Core dashboard and ship overview.
pub const FLAG_DASHBOARD: u32 = 1 << 0;
/// Progressive disclosure flag: Nebula scanning and exploration.
pub const FLAG_NEBULA_SCAN: u32 = 1 << 1;
/// Progressive disclosure flag: Marketplace and resource trading.
pub const FLAG_MARKETPLACE: u32 = 1 << 2;
/// Progressive disclosure flag: Guild membership and cooperative quests.
pub const FLAG_GUILDS: u32 = 1 << 3;
/// Progressive disclosure flag: DAO governance, tournaments, and PvP arenas.
pub const FLAG_GOVERNANCE_PVP: u32 = 1 << 4;
/// Bitmask containing all progressive disclosure feature flags.
pub const ALL_DISCLOSURE_FLAGS: u32 =
    FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE | FLAG_GUILDS | FLAG_GOVERNANCE_PVP;

/// Tracks a player's linear progress through the interactive tutorial.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct TutorialProgress {
    pub next_step: u32,
    pub completed_mask: u32,
    pub completed_count: u32,
    pub started_at: u64,
    pub completed_at: u64,
}

/// Basic onboarding profile record created when a new player joins.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct PlayerProfile {
    pub created_at: u64,
    pub tutorial_started: bool,
}

/// State for the initial welcome flow and chosen playstyle focus.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct WelcomeState {
    pub welcomed: bool,
    pub welcomed_at: u64,
    pub skipped_welcome: bool,
    pub selected_focus: u32,
}

/// Guided first actions tracked by the onboarding state machine.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
#[contracttype]
pub enum FirstAction {
    ConnectWallet = 0,
    MintFirstShip = 1,
    PerformFirstScan = 2,
    ExecuteFirstTrade = 3,
    JoinOrCreateGuild = 4,
}

/// Aggregated state for a player's guided first actions.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
#[contracttype]
pub struct FirstActionsProgress {
    pub completed_mask: u32,
    pub completed_count: u32,
    pub last_action_at: u64,
    pub all_completed: bool,
}

/// Progressive disclosure tier and unlocked feature bitmask for a player.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
#[contracttype]
pub struct DisclosureStatus {
    pub unlocked_mask: u32,
    pub tier_level: u32,
    pub unlocked_count: u32,
}

/// Receipt recorded when a player claims the tutorial completion bonus reward.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct CompletionRewardClaim {
    pub claimed: bool,
    pub claimed_at: u64,
    pub bonus_amount: i128,
    pub total_onboarding_reward: i128,
}

/// Consolidated read-only snapshot of a player's onboarding state for clients.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct OnboardingSummary {
    pub profile_exists: bool,
    pub welcomed: bool,
    pub tutorial_started: bool,
    pub tutorial_completed: bool,
    pub tutorial_skipped: bool,
    pub completed_steps: u32,
    pub next_step_index: u32,
    pub first_actions_completed: u32,
    pub disclosure_tier: u32,
    pub disclosure_mask: u32,
    pub starter_resources: i128,
    pub completion_reward_claimed: bool,
}

/// Errors returned by onboarding and tutorial operations.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
#[contracterror]
pub enum OnboardingError {
    AlreadyInitialized = 1,
    ProfileAlreadyExists = 2,
    ProfileNotFound = 3,
    TutorialAlreadyStarted = 4,
    TutorialNotStarted = 5,
    InvalidStep = 6,
    StepOutOfOrder = 7,
    StepAlreadyCompleted = 8,
    TutorialAlreadyCompleted = 9,
    InvalidPath = 10,
    Unauthorized = 11,
    WelcomeAlreadyCompleted = 12,
    InvalidFocus = 13,
    ActionAlreadyCompleted = 14,
    TutorialNotCompleted = 15,
    RewardAlreadyClaimed = 16,
    TutorialSkipped = 17,
    RewardOverflow = 18,
}

impl crate::error_standard::StandardContractError for OnboardingError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::AlreadyInitialized
            | Self::ProfileAlreadyExists
            | Self::TutorialAlreadyStarted
            | Self::TutorialNotStarted
            | Self::StepOutOfOrder
            | Self::StepAlreadyCompleted
            | Self::TutorialAlreadyCompleted
            | Self::WelcomeAlreadyCompleted
            | Self::ActionAlreadyCompleted
            | Self::TutorialNotCompleted
            | Self::RewardAlreadyClaimed
            | Self::TutorialSkipped => (ErrorKind::Conflict, false),
            Self::ProfileNotFound => (ErrorKind::NotFound, false),
            Self::InvalidStep | Self::InvalidPath | Self::InvalidFocus => {
                (ErrorKind::Validation, false)
            }
            Self::Unauthorized => (ErrorKind::Authorization, false),
            Self::RewardOverflow => (ErrorKind::Arithmetic, false),
        };
        crate::error_standard::ErrorDescriptor {
            module: "onboarding_tutorial",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

fn progress_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_prg"), player.clone())
}

fn profile_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_pfl"), player.clone())
}

fn resources_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_res"), player.clone())
}

fn welcome_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_wlc"), player.clone())
}

fn actions_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_act"), player.clone())
}

fn disclosure_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_dsc"), player.clone())
}

fn claim_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_clm"), player.clone())
}

fn skipped_key(player: &Address) -> (Symbol, Address) {
    (symbol_short!("onb_skp"), player.clone())
}

fn init_key() -> Symbol {
    symbol_short!("onb_init")
}

fn admin_key() -> Symbol {
    symbol_short!("onb_adm")
}

fn path_key() -> Symbol {
    symbol_short!("onb_path")
}

fn default_path(env: &Env) -> Vec<u32> {
    let mut path = Vec::new(env);
    for i in 0..TOTAL_STEPS {
        path.push_back(i);
    }
    path
}

fn ensure_initialized(env: &Env) {
    if !env.storage().persistent().has(&init_key()) {
        env.storage()
            .persistent()
            .set(&path_key(), &default_path(env));
        env.storage().persistent().set(&init_key(), &true);
    }
}

fn reward_for_step(step_id: u32) -> i128 {
    STEP_REWARDS[step_id as usize]
}

fn action_bit(action: FirstAction) -> u32 {
    1 << (action as u32)
}

fn disclosure_flag_for_step(completed_count: u32) -> u32 {
    match completed_count {
        0 => FLAG_DASHBOARD,
        1 => FLAG_DASHBOARD | FLAG_NEBULA_SCAN,
        2 => FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE,
        3 => FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE | FLAG_GUILDS,
        _ => ALL_DISCLOSURE_FLAGS,
    }
}

fn disclosure_flag_for_action(action: FirstAction) -> u32 {
    match action {
        FirstAction::ConnectWallet => FLAG_DASHBOARD,
        FirstAction::MintFirstShip => FLAG_NEBULA_SCAN,
        FirstAction::PerformFirstScan => FLAG_MARKETPLACE,
        FirstAction::ExecuteFirstTrade => FLAG_GUILDS,
        FirstAction::JoinOrCreateGuild => FLAG_GOVERNANCE_PVP,
    }
}

fn build_disclosure_status(mask: u32) -> DisclosureStatus {
    let normalized = mask & ALL_DISCLOSURE_FLAGS;
    let unlocked_count = normalized.count_ones();
    DisclosureStatus {
        unlocked_mask: normalized,
        tier_level: unlocked_count,
        unlocked_count,
    }
}

fn unlock_disclosure_flags(env: &Env, player: &Address, flags: u32) -> DisclosureStatus {
    let key = disclosure_key(player);
    let current = env
        .storage()
        .persistent()
        .get::<_, DisclosureStatus>(&key)
        .unwrap_or_default();
    let updated = build_disclosure_status(current.unlocked_mask | flags);
    if updated.unlocked_mask != current.unlocked_mask || !env.storage().persistent().has(&key) {
        env.storage().persistent().set(&key, &updated);
        env.events().publish(
            (symbol_short!("onb"), symbol_short!("unlock")),
            (player.clone(), updated.unlocked_mask, updated.tier_level),
        );
    }
    updated
}

fn credit_starter_resources(
    env: &Env,
    player: &Address,
    delta: i128,
) -> Result<i128, OnboardingError> {
    let r_key = resources_key(player);
    let current = env
        .storage()
        .persistent()
        .get::<_, i128>(&r_key)
        .unwrap_or(0);
    let updated = current
        .checked_add(delta)
        .ok_or(OnboardingError::RewardOverflow)?;
    env.storage().persistent().set(&r_key, &updated);
    Ok(updated)
}

/// Initialize the onboarding module with an administrator address.
pub fn init_onboarding(env: &Env, admin: &Address) -> Result<(), OnboardingError> {
    admin.require_auth();
    if env.storage().persistent().has(&admin_key()) {
        return Err(OnboardingError::AlreadyInitialized);
    }
    ensure_initialized(env);
    env.storage().persistent().set(&admin_key(), admin);
    Ok(())
}

/// Create a player onboarding profile, unlock tier-0 dashboard disclosure, and start the tutorial.
pub fn create_profile(env: &Env, player: &Address) -> Result<(), OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    let p_key = profile_key(player);
    if env.storage().persistent().has(&p_key) {
        return Err(OnboardingError::ProfileAlreadyExists);
    }

    let profile = PlayerProfile {
        created_at: env.ledger().timestamp(),
        tutorial_started: true,
    };
    env.storage().persistent().set(&p_key, &profile);
    unlock_disclosure_flags(env, player, FLAG_DASHBOARD);

    start_tutorial_internal(env, player)
}

/// Complete the initial welcome flow and record the player's chosen playstyle focus (`0..=3`).
pub fn complete_welcome(
    env: &Env,
    player: &Address,
    focus: u32,
) -> Result<WelcomeState, OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    if focus > MAX_FOCUS_ID {
        return Err(OnboardingError::InvalidFocus);
    }
    if !env.storage().persistent().has(&profile_key(player)) {
        return Err(OnboardingError::ProfileNotFound);
    }

    let w_key = welcome_key(player);
    if env.storage().persistent().has(&w_key) {
        return Err(OnboardingError::WelcomeAlreadyCompleted);
    }

    let state = WelcomeState {
        welcomed: true,
        welcomed_at: env.ledger().timestamp(),
        skipped_welcome: false,
        selected_focus: focus,
    };
    env.storage().persistent().set(&w_key, &state);
    unlock_disclosure_flags(env, player, FLAG_DASHBOARD);
    env.events().publish(
        (symbol_short!("onb"), symbol_short!("welcome")),
        (player.clone(), focus),
    );
    Ok(state)
}

/// Skip the welcome introduction while recording default focus (`0`) and dashboard unlock.
pub fn skip_welcome(env: &Env, player: &Address) -> Result<WelcomeState, OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    if !env.storage().persistent().has(&profile_key(player)) {
        return Err(OnboardingError::ProfileNotFound);
    }

    let w_key = welcome_key(player);
    if env.storage().persistent().has(&w_key) {
        return Err(OnboardingError::WelcomeAlreadyCompleted);
    }

    let state = WelcomeState {
        welcomed: true,
        welcomed_at: env.ledger().timestamp(),
        skipped_welcome: true,
        selected_focus: 0,
    };
    env.storage().persistent().set(&w_key, &state);
    unlock_disclosure_flags(env, player, FLAG_DASHBOARD);
    Ok(state)
}

/// Fetch a player's welcome flow state if recorded.
pub fn get_welcome_state(env: &Env, player: &Address) -> Option<WelcomeState> {
    env.storage().persistent().get(&welcome_key(player))
}

/// Start the tutorial for an existing onboarding profile.
pub fn start_tutorial(env: &Env, player: &Address) -> Result<(), OnboardingError> {
    player.require_auth();
    start_tutorial_internal(env, player)
}

fn start_tutorial_internal(env: &Env, player: &Address) -> Result<(), OnboardingError> {
    ensure_initialized(env);

    let p_key = profile_key(player);
    if !env.storage().persistent().has(&p_key) {
        return Err(OnboardingError::ProfileNotFound);
    }

    let key = progress_key(player);
    if env.storage().persistent().has(&key) {
        return Err(OnboardingError::TutorialAlreadyStarted);
    }

    let progress = TutorialProgress {
        next_step: 0,
        completed_mask: 0,
        completed_count: 0,
        started_at: env.ledger().timestamp(),
        completed_at: 0,
    };

    env.storage().persistent().set(&key, &progress);
    env.events().publish(
        (symbol_short!("tutorial"), symbol_short!("started")),
        player.clone(),
    );

    Ok(())
}

/// Allow an experienced player to opt out of the tutorial and unlock all disclosure tiers.
/// Skipping forfeits the tutorial completion bonus reward.
pub fn skip_tutorial(env: &Env, player: &Address) -> Result<(), OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    let key = progress_key(player);
    let progress = env
        .storage()
        .persistent()
        .get::<_, TutorialProgress>(&key)
        .ok_or(OnboardingError::TutorialNotStarted)?;

    if progress.completed_count >= TOTAL_STEPS {
        return Err(OnboardingError::TutorialAlreadyCompleted);
    }

    let s_key = skipped_key(player);
    if env
        .storage()
        .persistent()
        .get::<_, bool>(&s_key)
        .unwrap_or(false)
    {
        return Err(OnboardingError::TutorialSkipped);
    }

    env.storage().persistent().set(&s_key, &true);
    unlock_disclosure_flags(env, player, ALL_DISCLOSURE_FLAGS);
    env.events().publish(
        (symbol_short!("onb"), symbol_short!("skipped")),
        player.clone(),
    );
    Ok(())
}

/// Complete the next expected tutorial step, credit its step reward, and advance disclosure.
pub fn complete_tutorial_step(
    env: &Env,
    player: &Address,
    step_id: u32,
) -> Result<i128, OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    if step_id >= TOTAL_STEPS {
        return Err(OnboardingError::InvalidStep);
    }

    if env
        .storage()
        .persistent()
        .get::<_, bool>(&skipped_key(player))
        .unwrap_or(false)
    {
        return Err(OnboardingError::TutorialSkipped);
    }

    let key = progress_key(player);
    let mut progress = env
        .storage()
        .persistent()
        .get::<_, TutorialProgress>(&key)
        .ok_or(OnboardingError::TutorialNotStarted)?;

    if progress.completed_count >= TOTAL_STEPS {
        return Err(OnboardingError::TutorialAlreadyCompleted);
    }

    if (progress.completed_mask & (1 << step_id)) != 0 {
        return Err(OnboardingError::StepAlreadyCompleted);
    }

    let path = env
        .storage()
        .persistent()
        .get::<_, Vec<u32>>(&path_key())
        .unwrap_or_else(|| default_path(env));

    let expected_step = path
        .get(progress.next_step)
        .ok_or(OnboardingError::InvalidPath)?;

    if step_id != expected_step {
        return Err(OnboardingError::StepOutOfOrder);
    }

    progress.completed_mask |= 1 << step_id;
    progress.completed_count += 1;
    progress.next_step += 1;

    let reward = reward_for_step(step_id);
    let total_resources = credit_starter_resources(env, player, reward)?;
    unlock_disclosure_flags(env, player, disclosure_flag_for_step(progress.completed_count));

    env.events().publish(
        (symbol_short!("onb"), symbol_short!("step")),
        (player.clone(), step_id, reward),
    );

    if progress.completed_count == TOTAL_STEPS {
        progress.completed_at = env.ledger().timestamp();
        env.events().publish(
            (symbol_short!("tutorial"), symbol_short!("done")),
            (player.clone(), total_resources),
        );
    }

    env.storage().persistent().set(&key, &progress);

    Ok(reward)
}

/// Record completion of a guided first action in the player's onboarding state machine.
pub fn record_first_action(
    env: &Env,
    player: &Address,
    action: FirstAction,
) -> Result<FirstActionsProgress, OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    if !env.storage().persistent().has(&profile_key(player)) {
        return Err(OnboardingError::ProfileNotFound);
    }

    let key = actions_key(player);
    let mut state = env
        .storage()
        .persistent()
        .get::<_, FirstActionsProgress>(&key)
        .unwrap_or_default();

    let bit = action_bit(action);
    if (state.completed_mask & bit) != 0 {
        return Err(OnboardingError::ActionAlreadyCompleted);
    }

    state.completed_mask |= bit;
    state.completed_count = state.completed_mask.count_ones();
    state.last_action_at = env.ledger().timestamp();
    state.all_completed = state.completed_mask == ALL_FIRST_ACTIONS_MASK;

    env.storage().persistent().set(&key, &state);

    let unlock = if state.all_completed {
        ALL_DISCLOSURE_FLAGS
    } else {
        disclosure_flag_for_action(action)
    };
    unlock_disclosure_flags(env, player, unlock);

    env.events().publish(
        (symbol_short!("onb"), symbol_short!("action")),
        (player.clone(), action as u32, state.completed_count),
    );

    Ok(state)
}

/// Read the player's first-actions guidance state.
pub fn get_first_actions(env: &Env, player: &Address) -> FirstActionsProgress {
    env.storage()
        .persistent()
        .get::<_, FirstActionsProgress>(&actions_key(player))
        .unwrap_or_default()
}

/// Return the next recommended first action the player has not yet completed.
pub fn get_next_guided_action(env: &Env, player: &Address) -> Option<FirstAction> {
    let state = get_first_actions(env, player);
    let ordered = [
        FirstAction::ConnectWallet,
        FirstAction::MintFirstShip,
        FirstAction::PerformFirstScan,
        FirstAction::ExecuteFirstTrade,
        FirstAction::JoinOrCreateGuild,
    ];
    for action in ordered {
        if (state.completed_mask & action_bit(action)) == 0 {
            return Some(action);
        }
    }
    None
}

/// Read the player's progressive disclosure tier and unlocked feature flags.
pub fn get_disclosure_status(env: &Env, player: &Address) -> DisclosureStatus {
    env.storage()
        .persistent()
        .get::<_, DisclosureStatus>(&disclosure_key(player))
        .unwrap_or_default()
}

/// Return `true` when all bits in `feature_flag` are unlocked for `player`.
pub fn is_feature_unlocked(env: &Env, player: &Address, feature_flag: u32) -> bool {
    if feature_flag == 0 {
        return true;
    }
    let status = get_disclosure_status(env, player);
    (status.unlocked_mask & feature_flag) == feature_flag
}

/// Claim the one-time onboarding completion bonus reward.
///
/// Enforces player authentication, full tutorial completion (not skipped), and strict
/// anti-double-claim protection.
pub fn claim_completion_reward(
    env: &Env,
    player: &Address,
) -> Result<CompletionRewardClaim, OnboardingError> {
    player.require_auth();
    ensure_initialized(env);

    if env
        .storage()
        .persistent()
        .get::<_, bool>(&skipped_key(player))
        .unwrap_or(false)
    {
        return Err(OnboardingError::TutorialSkipped);
    }

    let progress = env
        .storage()
        .persistent()
        .get::<_, TutorialProgress>(&progress_key(player))
        .ok_or(OnboardingError::TutorialNotStarted)?;

    if progress.completed_count < TOTAL_STEPS {
        return Err(OnboardingError::TutorialNotCompleted);
    }

    let c_key = claim_key(player);
    if env.storage().persistent().has(&c_key) {
        return Err(OnboardingError::RewardAlreadyClaimed);
    }

    let total_reward = credit_starter_resources(env, player, COMPLETION_BONUS_REWARD)?;
    let receipt = CompletionRewardClaim {
        claimed: true,
        claimed_at: env.ledger().timestamp(),
        bonus_amount: COMPLETION_BONUS_REWARD,
        total_onboarding_reward: total_reward,
    };

    env.storage().persistent().set(&c_key, &receipt);
    env.events().publish(
        (symbol_short!("onb"), symbol_short!("reward")),
        (player.clone(), COMPLETION_BONUS_REWARD, total_reward),
    );

    Ok(receipt)
}

/// Retrieve the completion reward claim receipt for `player`, if claimed.
pub fn get_completion_reward_claim(env: &Env, player: &Address) -> Option<CompletionRewardClaim> {
    env.storage().persistent().get(&claim_key(player))
}

/// Return a single consolidated onboarding status snapshot for `player`.
pub fn get_onboarding_summary(env: &Env, player: &Address) -> OnboardingSummary {
    let profile_exists = env.storage().persistent().has(&profile_key(player));
    let welcomed = get_welcome_state(env, player).is_some_and(|w| w.welcomed);
    let progress = get_tutorial_progress(env, player);
    let tutorial_skipped = env
        .storage()
        .persistent()
        .get::<_, bool>(&skipped_key(player))
        .unwrap_or(false);
    let actions = get_first_actions(env, player);
    let disclosure = get_disclosure_status(env, player);
    let claimed = get_completion_reward_claim(env, player).is_some_and(|c| c.claimed);

    let (tutorial_started, tutorial_completed, completed_steps, next_step_index) = match progress {
        Some(p) => (
            true,
            p.completed_count >= TOTAL_STEPS,
            p.completed_count,
            p.next_step,
        ),
        None => (false, false, 0, 0),
    };

    OnboardingSummary {
        profile_exists,
        welcomed,
        tutorial_started,
        tutorial_completed,
        tutorial_skipped,
        completed_steps,
        next_step_index,
        first_actions_completed: actions.completed_count,
        disclosure_tier: disclosure.tier_level,
        disclosure_mask: disclosure.unlocked_mask,
        starter_resources: get_starter_resources(env, player),
        completion_reward_claimed: claimed,
    }
}

/// Get tutorial progress for a player.
pub fn get_tutorial_progress(env: &Env, player: &Address) -> Option<TutorialProgress> {
    env.storage().persistent().get(&progress_key(player))
}

/// Get total starter resources earned from onboarding steps and completion bonus.
pub fn get_starter_resources(env: &Env, player: &Address) -> i128 {
    env.storage()
        .persistent()
        .get::<_, i128>(&resources_key(player))
        .unwrap_or(0)
}

/// Get the currently configured tutorial step path.
pub fn get_tutorial_path(env: &Env) -> Vec<u32> {
    env.storage()
        .persistent()
        .get::<_, Vec<u32>>(&path_key())
        .unwrap_or_else(|| default_path(env))
}

/// Admin function to configure a custom permutation of tutorial step IDs (`0..TOTAL_STEPS`).
pub fn set_tutorial_path(
    env: &Env,
    admin: &Address,
    path: Vec<u32>,
) -> Result<(), OnboardingError> {
    admin.require_auth();
    ensure_initialized(env);

    let stored_admin = env
        .storage()
        .persistent()
        .get::<_, Address>(&admin_key())
        .ok_or(OnboardingError::Unauthorized)?;

    if stored_admin != *admin {
        return Err(OnboardingError::Unauthorized);
    }

    if path.len() != TOTAL_STEPS {
        return Err(OnboardingError::InvalidPath);
    }

    let mut seen_mask: u32 = 0;
    for i in 0..path.len() {
        let step = path.get(i).ok_or(OnboardingError::InvalidPath)?;
        if step >= TOTAL_STEPS {
            return Err(OnboardingError::InvalidPath);
        }
        let bit = 1 << step;
        if (seen_mask & bit) != 0 {
            return Err(OnboardingError::InvalidPath);
        }
        seen_mask |= bit;
    }

    env.storage().persistent().set(&path_key(), &path);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{contract, contractimpl};

    #[contract]
    struct OnboardingTestContract;

    #[contractimpl]
    impl OnboardingTestContract {}

    struct Harness {
        env: Env,
        contract: Address,
        admin: Address,
        player: Address,
    }

    fn harness() -> Harness {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.timestamp = 10_000);
        let contract = env.register(OnboardingTestContract, ());
        let admin = Address::generate(&env);
        let player = Address::generate(&env);
        Harness {
            env,
            contract,
            admin,
            player,
        }
    }

    impl Harness {
        fn run<T>(&self, f: impl FnOnce() -> T) -> T {
            self.env.as_contract(&self.contract, f)
        }
    }

    #[test]
    fn init_and_reject_double_init() {
        let h = harness();
        h.run(|| {
            assert_eq!(init_onboarding(&h.env, &h.admin), Ok(()));
            assert_eq!(
                init_onboarding(&h.env, &h.admin),
                Err(OnboardingError::AlreadyInitialized)
            );
        });
    }

    #[test]
    fn welcome_flow_records_focus_and_rejects_duplicate_or_invalid() {
        let h = harness();
        h.run(|| {
            assert_eq!(
                complete_welcome(&h.env, &h.player, 1),
                Err(OnboardingError::ProfileNotFound)
            );

            create_profile(&h.env, &h.player).unwrap();

            assert_eq!(
                complete_welcome(&h.env, &h.player, MAX_FOCUS_ID + 1),
                Err(OnboardingError::InvalidFocus)
            );

            let state = complete_welcome(&h.env, &h.player, 2).unwrap();
            assert!(state.welcomed);
            assert!(!state.skipped_welcome);
            assert_eq!(state.selected_focus, 2);
            assert_eq!(state.welcomed_at, 10_000);
            assert_eq!(get_welcome_state(&h.env, &h.player), Some(state));

            assert_eq!(
                complete_welcome(&h.env, &h.player, 1),
                Err(OnboardingError::WelcomeAlreadyCompleted)
            );
        });
    }

    #[test]
    fn skip_welcome_sets_default_focus_and_unlocks_dashboard() {
        let h = harness();
        h.run(|| {
            create_profile(&h.env, &h.player).unwrap();
            let state = skip_welcome(&h.env, &h.player).unwrap();
            assert!(state.welcomed);
            assert!(state.skipped_welcome);
            assert_eq!(state.selected_focus, 0);
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_DASHBOARD));
        });
    }

    #[test]
    fn linear_tutorial_progression_disclosure_and_completion_claim() {
        let h = harness();
        h.run(|| {
            create_profile(&h.env, &h.player).unwrap();
            complete_welcome(&h.env, &h.player, 0).unwrap();

            // Cannot claim before completing all steps.
            assert_eq!(
                claim_completion_reward(&h.env, &h.player),
                Err(OnboardingError::TutorialNotCompleted)
            );

            // Out-of-order step is rejected.
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, 1),
                Err(OnboardingError::StepOutOfOrder)
            );

            // Invalid step ID is rejected.
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, TOTAL_STEPS),
                Err(OnboardingError::InvalidStep)
            );

            let mut expected_total: i128 = 0;
            for step in 0..TOTAL_STEPS {
                let reward = complete_tutorial_step(&h.env, &h.player, step).unwrap();
                assert_eq!(reward, STEP_REWARDS[step as usize]);
                expected_total += reward;
                assert_eq!(get_starter_resources(&h.env, &h.player), expected_total);
            }

            // All disclosure tiers unlocked upon completing step 5.
            let disclosure = get_disclosure_status(&h.env, &h.player);
            assert_eq!(disclosure.unlocked_mask, ALL_DISCLOSURE_FLAGS);
            assert_eq!(disclosure.tier_level, 5);
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_GOVERNANCE_PVP));

            // Extra step rejected once tutorial is complete.
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, 0),
                Err(OnboardingError::TutorialAlreadyCompleted)
            );

            // Claim completion bonus exactly once.
            let receipt = claim_completion_reward(&h.env, &h.player).unwrap();
            assert!(receipt.claimed);
            assert_eq!(receipt.bonus_amount, COMPLETION_BONUS_REWARD);
            assert_eq!(
                receipt.total_onboarding_reward,
                expected_total + COMPLETION_BONUS_REWARD
            );
            assert_eq!(
                get_starter_resources(&h.env, &h.player),
                expected_total + COMPLETION_BONUS_REWARD
            );

            // Anti-double-claim: second claim fails and balance does not change.
            assert_eq!(
                claim_completion_reward(&h.env, &h.player),
                Err(OnboardingError::RewardAlreadyClaimed)
            );
            assert_eq!(
                get_starter_resources(&h.env, &h.player),
                expected_total + COMPLETION_BONUS_REWARD
            );

            let summary = get_onboarding_summary(&h.env, &h.player);
            assert!(summary.profile_exists);
            assert!(summary.welcomed);
            assert!(summary.tutorial_completed);
            assert!(!summary.tutorial_skipped);
            assert!(summary.completion_reward_claimed);
            assert_eq!(summary.completed_steps, TOTAL_STEPS);
        });
    }

    #[test]
    fn first_actions_state_machine_guides_and_unlocks_milestones() {
        let h = harness();
        h.run(|| {
            create_profile(&h.env, &h.player).unwrap();
            assert_eq!(
                get_next_guided_action(&h.env, &h.player),
                Some(FirstAction::ConnectWallet)
            );

            let s1 = record_first_action(&h.env, &h.player, FirstAction::ConnectWallet).unwrap();
            assert_eq!(s1.completed_count, 1);
            assert!(!s1.all_completed);
            assert_eq!(
                get_next_guided_action(&h.env, &h.player),
                Some(FirstAction::MintFirstShip)
            );

            // Duplicate action rejected.
            assert_eq!(
                record_first_action(&h.env, &h.player, FirstAction::ConnectWallet),
                Err(OnboardingError::ActionAlreadyCompleted)
            );

            record_first_action(&h.env, &h.player, FirstAction::MintFirstShip).unwrap();
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_NEBULA_SCAN));

            record_first_action(&h.env, &h.player, FirstAction::PerformFirstScan).unwrap();
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_MARKETPLACE));

            record_first_action(&h.env, &h.player, FirstAction::ExecuteFirstTrade).unwrap();
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_GUILDS));

            let final_state =
                record_first_action(&h.env, &h.player, FirstAction::JoinOrCreateGuild).unwrap();
            assert!(final_state.all_completed);
            assert_eq!(final_state.completed_count, TOTAL_FIRST_ACTIONS);
            assert_eq!(get_next_guided_action(&h.env, &h.player), None);
            assert!(is_feature_unlocked(&h.env, &h.player, FLAG_GOVERNANCE_PVP));
        });
    }

    #[test]
    fn skip_tutorial_unlocks_features_and_forfeits_completion_bonus() {
        let h = harness();
        h.run(|| {
            create_profile(&h.env, &h.player).unwrap();
            skip_tutorial(&h.env, &h.player).unwrap();

            assert!(is_feature_unlocked(&h.env, &h.player, ALL_DISCLOSURE_FLAGS));
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, 0),
                Err(OnboardingError::TutorialSkipped)
            );
            assert_eq!(
                claim_completion_reward(&h.env, &h.player),
                Err(OnboardingError::TutorialSkipped)
            );

            let summary = get_onboarding_summary(&h.env, &h.player);
            assert!(summary.tutorial_skipped);
            assert!(!summary.completion_reward_claimed);
        });
    }

    #[test]
    fn custom_tutorial_path_validation_and_progression() {
        let h = harness();
        let outsider = Address::generate(&h.env);
        h.run(|| {
            init_onboarding(&h.env, &h.admin).unwrap();

            // Duplicate step in path must be rejected.
            let mut dup_path = Vec::new(&h.env);
            for s in [0, 0, 2, 3, 4] {
                dup_path.push_back(s);
            }
            assert_eq!(
                set_tutorial_path(&h.env, &h.admin, dup_path),
                Err(OnboardingError::InvalidPath)
            );

            // Out-of-range step must be rejected.
            let mut oob_path = Vec::new(&h.env);
            for s in [0, 1, 2, 3, 9] {
                oob_path.push_back(s);
            }
            assert_eq!(
                set_tutorial_path(&h.env, &h.admin, oob_path),
                Err(OnboardingError::InvalidPath)
            );

            // Non-admin must be rejected.
            let mut rev_path = Vec::new(&h.env);
            for s in [4, 3, 2, 1, 0] {
                rev_path.push_back(s);
            }
            assert_eq!(
                set_tutorial_path(&h.env, &outsider, rev_path.clone()),
                Err(OnboardingError::Unauthorized)
            );

            // Valid custom path succeeds and controls step ordering.
            set_tutorial_path(&h.env, &h.admin, rev_path.clone()).unwrap();
            assert_eq!(get_tutorial_path(&h.env), rev_path);

            create_profile(&h.env, &h.player).unwrap();
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, 0),
                Err(OnboardingError::StepOutOfOrder)
            );
            assert_eq!(
                complete_tutorial_step(&h.env, &h.player, 4),
                Ok(STEP_REWARDS[4])
            );
        });
    }
}
