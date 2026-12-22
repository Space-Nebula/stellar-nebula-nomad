//! Blueprint creation and validation for craftable assets.
//!
use soroban_sdk::{contracterror, contracttype, symbol_short, Address, Env, Symbol, Vec};

/// Maximum blueprints that can be crafted in a single batch transaction.
pub const MAX_BATCH_CRAFT: u32 = 2;
/// Minimum number of components required for a valid blueprint recipe.
pub const MIN_COMPONENTS: u32 = 2;

// ─── Storage Keys ─────────────────────────────────────────────────────────────

#[derive(Clone)]
#[contracttype]
pub enum BlueprintKey {
    /// Individual blueprint data keyed by blueprint ID.
    Blueprint(u64),
    /// Global auto-increment counter for blueprint IDs.
    BlueprintCount,
}

// ─── Data Types ───────────────────────────────────────────────────────────────

/// Rarity tier derived from the number of components used.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub enum BlueprintRarity {
    /// 2–3 components.
    Common,
    /// 4–5 components.
    Uncommon,
    /// 6+ components.
    Rare,
}

/// A tradeable, soul-bound ship upgrade blueprint NFT.
#[derive(Clone)]
#[contracttype]
pub struct Blueprint {
    pub id: u64,
    /// Blueprint is soul-bound to this address until applied.
    pub owner: Address,
    pub components: Vec<Symbol>,
    pub rarity: BlueprintRarity,
    /// True once consumed by apply_blueprint_to_ship.
    pub applied: bool,
    pub created_at: u64,
}

// ─── Errors ───────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum BlueprintError {
    BlueprintNotFound = 1,
    InvalidComponents = 2,
    AlreadyApplied = 3,
    NotOwner = 4,
    BatchTooLarge = 5,
}

impl crate::error_standard::StandardContractError for BlueprintError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::BlueprintNotFound => (ErrorKind::NotFound, false),
            Self::InvalidComponents => (ErrorKind::Validation, false),
            Self::AlreadyApplied => (ErrorKind::Conflict, false),
            Self::NotOwner => (ErrorKind::Authorization, false),
            Self::BatchTooLarge => (ErrorKind::ResourceLimit, false),
        };
        crate::error_standard::ErrorDescriptor {
            module: "blueprint_factory",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn rarity_from_components(count: u32) -> BlueprintRarity {
    match count {
        0..=3 => BlueprintRarity::Common,
        4..=5 => BlueprintRarity::Uncommon,
        _ => BlueprintRarity::Rare,
    }
}

fn mint_blueprint(
    env: &Env,
    owner: &Address,
    components: Vec<Symbol>,
) -> Result<u64, BlueprintError> {
    if components.len() < MIN_COMPONENTS {
        return Err(BlueprintError::InvalidComponents);
    }

    let id: u64 = env
        .storage()
        .instance()
        .get(&BlueprintKey::BlueprintCount)
        .unwrap_or(0u64)
        + 1;
    env.storage()
        .instance()
        .set(&BlueprintKey::BlueprintCount, &id);

    let rarity = rarity_from_components(components.len());
    let blueprint = Blueprint {
        id,
        owner: owner.clone(),
        components,
        rarity,
        applied: false,
        created_at: env.ledger().timestamp(),
    };

    env.storage()
        .persistent()
        .set(&BlueprintKey::Blueprint(id), &blueprint);

    env.events().publish(
        (symbol_short!("blueprnt"), symbol_short!("crafted")),
        (owner.clone(), id),
    );

    Ok(id)
}

// ─── Functions ────────────────────────────────────────────────────────────────

/// Mint a blueprint NFT from harvested resource components.
///
/// Requires at least `MIN_COMPONENTS` symbols. Rarity is derived from
/// component count. The blueprint is soul-bound to `owner` until applied.
/// Emits `BlueprintCrafted`.
pub fn craft_blueprint(
    env: &Env,
    owner: Address,
    components: Vec<Symbol>,
) -> Result<u64, BlueprintError> {
    owner.require_auth();
    mint_blueprint(env, &owner, components)
}

/// Craft up to `MAX_BATCH_CRAFT` blueprints in a single transaction.
///
/// Returns a Vec of the minted blueprint IDs in the same order as the
/// input recipes.
pub fn batch_craft_blueprints(
    env: &Env,
    owner: Address,
    recipes: Vec<Vec<Symbol>>,
) -> Result<Vec<u64>, BlueprintError> {
    owner.require_auth();

    if recipes.len() > MAX_BATCH_CRAFT {
        return Err(BlueprintError::BatchTooLarge);
    }

    let mut ids: Vec<u64> = Vec::new(env);
    for i in 0..recipes.len() {
        let components = recipes.get(i).unwrap();
        let id = mint_blueprint(env, &owner, components)?;
        ids.push_back(id);
    }

    Ok(ids)
}

/// Consume a blueprint and permanently upgrade a ship.
///
/// The blueprint is marked as applied (consumed) and cannot be reused.
/// Emits `BlueprintApplied` — the actual ship stat upgrade is handled
/// by the ship contract that listens for this event.
pub fn apply_blueprint_to_ship(
    env: &Env,
    owner: Address,
    blueprint_id: u64,
    ship_id: u64,
) -> Result<(), BlueprintError> {
    owner.require_auth();

    let mut blueprint: Blueprint = env
        .storage()
        .persistent()
        .get(&BlueprintKey::Blueprint(blueprint_id))
        .ok_or(BlueprintError::BlueprintNotFound)?;

    if blueprint.owner != owner {
        return Err(BlueprintError::NotOwner);
    }

    if blueprint.applied {
        return Err(BlueprintError::AlreadyApplied);
    }

    blueprint.applied = true;
    env.storage()
        .persistent()
        .set(&BlueprintKey::Blueprint(blueprint_id), &blueprint);

    env.events().publish(
        (symbol_short!("blueprnt"), symbol_short!("applied")),
        (owner, blueprint_id, ship_id),
    );

    Ok(())
}

/// Retrieve a blueprint by ID.
pub fn get_blueprint(env: &Env, blueprint_id: u64) -> Result<Blueprint, BlueprintError> {
    env.storage()
        .persistent()
        .get(&BlueprintKey::Blueprint(blueprint_id))
        .ok_or(BlueprintError::BlueprintNotFound)
}

// ─── Blueprint Trading ────────────────────────────────────────────────────────

/// Transfer a blueprint to a new owner (trade / gift).
///
/// Only the current soul-bound owner may initiate the transfer, and only
/// unapplied blueprints can be traded. Emits `BlueprintTransferred`.
pub fn transfer_blueprint(
    env: &Env,
    from: Address,
    to: Address,
    blueprint_id: u64,
) -> Result<(), BlueprintError> {
    from.require_auth();

    let mut blueprint: Blueprint = env
        .storage()
        .persistent()
        .get(&BlueprintKey::Blueprint(blueprint_id))
        .ok_or(BlueprintError::BlueprintNotFound)?;

    if blueprint.owner != from {
        return Err(BlueprintError::NotOwner);
    }

    if blueprint.applied {
        return Err(BlueprintError::AlreadyApplied);
    }

    blueprint.owner = to.clone();
    env.storage()
        .persistent()
        .set(&BlueprintKey::Blueprint(blueprint_id), &blueprint);

    env.events().publish(
        (symbol_short!("blueprnt"), symbol_short!("xfrd")),
        (from, to, blueprint_id),
    );

    Ok(())
}

// ─── Unlock Progression ───────────────────────────────────────────────────────

/// A per-player counter tracking how many blueprints they have crafted.
/// Used to gate access to higher-rarity recipe tiers.
#[derive(Clone)]
#[contracttype]
pub enum BlueprintProgressKey {
    CraftCount(Address),
}

/// Minimum blueprints a player must have crafted to unlock Uncommon recipes.
pub const UNLOCK_UNCOMMON_THRESHOLD: u32 = 5;
/// Minimum blueprints crafted to unlock Rare recipes.
pub const UNLOCK_RARE_THRESHOLD: u32 = 20;

fn increment_craft_count(env: &Env, owner: &Address) -> u32 {
    let key = BlueprintProgressKey::CraftCount(owner.clone());
    let count: u32 = env.storage().persistent().get(&key).unwrap_or(0);
    let next = count.saturating_add(1);
    env.storage().persistent().set(&key, &next);
    next
}

/// Returns the number of blueprints crafted by this player.
pub fn get_craft_count(env: &Env, owner: &Address) -> u32 {
    env.storage()
        .persistent()
        .get(&BlueprintProgressKey::CraftCount(owner.clone()))
        .unwrap_or(0)
}

/// Returns whether the player has unlocked Uncommon rarity blueprints.
pub fn has_unlocked_uncommon(env: &Env, owner: &Address) -> bool {
    get_craft_count(env, owner) >= UNLOCK_UNCOMMON_THRESHOLD
}

/// Returns whether the player has unlocked Rare rarity blueprints.
pub fn has_unlocked_rare(env: &Env, owner: &Address) -> bool {
    get_craft_count(env, owner) >= UNLOCK_RARE_THRESHOLD
}

/// Craft a blueprint with progression tracking and rarity gating.
///
/// Identical to `craft_blueprint` but enforces unlock thresholds: Uncommon
/// blueprints require ≥ `UNLOCK_UNCOMMON_THRESHOLD` prior crafts, Rare
/// blueprints require ≥ `UNLOCK_RARE_THRESHOLD`.
pub fn craft_blueprint_gated(
    env: &Env,
    owner: Address,
    components: Vec<Symbol>,
) -> Result<u64, BlueprintError> {
    owner.require_auth();

    if components.len() < MIN_COMPONENTS {
        return Err(BlueprintError::InvalidComponents);
    }

    // Check progression gate before minting.
    let rarity = rarity_from_components(components.len());
    match rarity {
        BlueprintRarity::Uncommon if !has_unlocked_uncommon(env, &owner) => {
            return Err(BlueprintError::InvalidComponents);
        }
        BlueprintRarity::Rare if !has_unlocked_rare(env, &owner) => {
            return Err(BlueprintError::InvalidComponents);
        }
        _ => {}
    }

    let id = mint_blueprint(env, &owner, components)?;
    increment_craft_count(env, &owner);
    Ok(id)
}
