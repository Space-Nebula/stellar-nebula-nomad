//! Guild Wars System (Issue #530)
use soroban_sdk::{contracttype, symbol_short, Address, Env, String, Vec};

#[contracttype]
#[derive(Clone)]
pub struct Territory {
    pub id: u32,
    pub name: String,
    pub owner: Option<Address>,
    pub resource_bonus: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct WarDeclaration {
    pub attacker: Address,
    pub defender: Address,
    pub stake: i128,
    pub start_time: u64,
    pub end_time: u64,
}

#[contracttype]
#[derive(Clone, Copy)]
pub enum BattleStrategy {
    Aggressive,
    Defensive,
    Balanced,
}

// ─── War State ────────────────────────────────────────────────────────────────

/// Overall lifecycle state of a war.
#[derive(Clone, Copy, Debug, PartialEq)]
#[contracttype]
pub enum WarStatus {
    Active,
    Concluded,
}

/// Full war record stored on-chain.
#[derive(Clone)]
#[contracttype]
pub struct WarRecord {
    pub id: u32,
    pub attacker: Address,
    pub defender: Address,
    pub stake: i128,
    pub start_time: u64,
    pub end_time: u64,
    pub attacker_wins: u32,
    pub defender_wins: u32,
    pub status: WarStatus,
    /// Set once concluded.
    pub winner: Option<Address>,
}

#[derive(Clone)]
#[contracttype]
pub enum ClanWarsKey {
    /// Auto-increment war ID counter.
    WarCount,
    /// Individual war records.
    War(u32),
    /// Territory ownership records.
    Territory(u32),
}

// ─── Territory Control ───────────────────────────────────────────────────────

/// Claim an unowned territory on behalf of an address.
///
/// Returns an error string if the territory is already owned.
pub fn claim_territory(
    env: &Env,
    claimant: &Address,
    territory_id: u32,
    name: String,
    resource_bonus: u32,
) -> Result<(), String> {
    claimant.require_auth();
    let key = ClanWarsKey::Territory(territory_id);

    if let Some(existing) = env
        .storage()
        .persistent()
        .get::<_, Territory>(&key)
    {
        if existing.owner.is_some() {
            return Err(String::from_str(env, "Territory already owned"));
        }
    }

    let territory = Territory {
        id: territory_id,
        name,
        owner: Some(claimant.clone()),
        resource_bonus,
    };
    env.storage().persistent().set(&key, &territory);

    env.events().publish(
        (symbol_short!("clan"), symbol_short!("terr_clm")),
        (claimant.clone(), territory_id),
    );

    Ok(())
}

/// Transfer territory ownership to the new owner (called after a battle victory).
pub fn transfer_territory(env: &Env, territory_id: u32, new_owner: &Address) {
    let key = ClanWarsKey::Territory(territory_id);
    if let Some(mut territory) = env.storage().persistent().get::<_, Territory>(&key) {
        territory.owner = Some(new_owner.clone());
        env.storage().persistent().set(&key, &territory);
    }
}

/// Retrieve a territory record.
pub fn get_territory(env: &Env, territory_id: u32) -> Option<Territory> {
    env.storage()
        .persistent()
        .get(&ClanWarsKey::Territory(territory_id))
}

// ─── War Declaration ─────────────────────────────────────────────────────────

pub fn declare_war(
    env: &Env,
    attacker: &Address,
    defender: &Address,
    stake: i128,
) -> Result<(), String> {
    // Stub: Validate guilds exist, stake amount, create war
    if stake < 1000 {
        return Err(String::from_str(env, "Minimum stake is 1000"));
    }
    Ok(())
}

/// Declare a war and store a WarRecord on-chain. Returns the new war ID.
pub fn declare_war_full(
    env: &Env,
    attacker: &Address,
    defender: &Address,
    stake: i128,
    duration_secs: u64,
) -> Result<u32, String> {
    attacker.require_auth();
    if stake < 1000 {
        return Err(String::from_str(env, "Minimum stake is 1000"));
    }

    let war_id: u32 = env
        .storage()
        .instance()
        .get(&ClanWarsKey::WarCount)
        .unwrap_or(0);

    let now = env.ledger().timestamp();
    let record = WarRecord {
        id: war_id,
        attacker: attacker.clone(),
        defender: defender.clone(),
        stake,
        start_time: now,
        end_time: now.saturating_add(duration_secs),
        attacker_wins: 0,
        defender_wins: 0,
        status: WarStatus::Active,
        winner: None,
    };

    env.storage()
        .instance()
        .set(&ClanWarsKey::War(war_id), &record);
    env.storage()
        .instance()
        .set(&ClanWarsKey::WarCount, &(war_id + 1));

    env.events().publish(
        (symbol_short!("clan"), symbol_short!("war_dcl")),
        (attacker.clone(), defender.clone(), war_id, stake),
    );

    Ok(war_id)
}

/// Record a battle result inside a war. Returns `Some(winner)` once victory
/// conditions are met (first to 3 battle wins), `None` while still ongoing.
pub fn record_battle_result(
    env: &Env,
    war_id: u32,
    winner: &Address,
) -> Result<Option<Address>, String> {
    let key = ClanWarsKey::War(war_id);
    let mut record = env
        .storage()
        .instance()
        .get::<_, WarRecord>(&key)
        .ok_or_else(|| String::from_str(env, "War not found"))?;

    if record.status != WarStatus::Active {
        return Err(String::from_str(env, "War already concluded"));
    }

    // Identify side.
    if *winner == record.attacker {
        record.attacker_wins = record.attacker_wins.saturating_add(1);
    } else if *winner == record.defender {
        record.defender_wins = record.defender_wins.saturating_add(1);
    } else {
        return Err(String::from_str(env, "Winner not a war participant"));
    }

    // Victory condition: first to 3 wins.
    let war_winner = check_victory_conditions(&record);
    if let Some(ref w) = war_winner {
        record.status = WarStatus::Concluded;
        record.winner = Some(w.clone());

        env.events().publish(
            (symbol_short!("clan"), symbol_short!("war_end")),
            (war_id, w.clone(), record.stake),
        );
    }

    env.storage().instance().set(&key, &record);
    Ok(war_winner)
}

/// Pure victory check: returns the winner's address if they have reached the
/// win threshold (3 wins), or `None` if the war continues.
pub fn check_victory_conditions(record: &WarRecord) -> Option<Address> {
    const WIN_THRESHOLD: u32 = 3;
    if record.attacker_wins >= WIN_THRESHOLD {
        return Some(record.attacker.clone());
    }
    if record.defender_wins >= WIN_THRESHOLD {
        return Some(record.defender.clone());
    }
    None
}

/// Retrieve a war record by ID.
pub fn get_war(env: &Env, war_id: u32) -> Option<WarRecord> {
    env.storage().instance().get(&ClanWarsKey::War(war_id))
}

/// Total wars ever declared.
pub fn get_war_count(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&ClanWarsKey::WarCount)
        .unwrap_or(0)
}

// ─── Reward Distribution ─────────────────────────────────────────────────────

/// Distribute staked rewards to the winner of a concluded war.
///
/// Emits a `WarReward` event carrying the winner and amount. Actual token
/// transfer is delegated to the calling contract (the staked amounts are held
/// in the outer contract's escrow).
pub fn distribute_war_rewards(env: &Env, war_id: u32) -> Result<(Address, i128), String> {
    let key = ClanWarsKey::War(war_id);
    let record = env
        .storage()
        .instance()
        .get::<_, WarRecord>(&key)
        .ok_or_else(|| String::from_str(env, "War not found"))?;

    if record.status != WarStatus::Concluded {
        return Err(String::from_str(env, "War not yet concluded"));
    }

    let winner = record
        .winner
        .clone()
        .ok_or_else(|| String::from_str(env, "No winner recorded"))?;

    env.events().publish(
        (symbol_short!("clan"), symbol_short!("wr_rwrd")),
        (winner.clone(), record.stake),
    );

    Ok((winner, record.stake))
}


/// Resolve a battle from the two strategies. Mirrors are settled by a coin
/// flip from `rng`; see [`resolve_battle_with`].
pub fn resolve_battle(
    env: &Env,
    attacker: &Address,
    defender: &Address,
    attacker_strategy: BattleStrategy,
    defender_strategy: BattleStrategy,
) -> Address {
    resolve_battle_with(
        &crate::traits::RealRandomnessProvider::new(env),
        attacker,
        defender,
        attacker_strategy,
        defender_strategy,
    )
}

/// Strategy triangle: Aggressive beats Balanced, Balanced beats Defensive,
/// Defensive beats Aggressive. A mirror match is a fair coin flip taken from
/// the injected [`RandomnessProvider`], so tests can pin either outcome.
pub fn resolve_battle_with<R: crate::traits::RandomnessProvider>(
    rng: &R,
    attacker: &Address,
    defender: &Address,
    attacker_strategy: BattleStrategy,
    defender_strategy: BattleStrategy,
) -> Address {
    let attacker_wins = match (attacker_strategy, defender_strategy) {
        (BattleStrategy::Aggressive, BattleStrategy::Balanced)
        | (BattleStrategy::Balanced, BattleStrategy::Defensive)
        | (BattleStrategy::Defensive, BattleStrategy::Aggressive) => true,
        (BattleStrategy::Balanced, BattleStrategy::Aggressive)
        | (BattleStrategy::Defensive, BattleStrategy::Balanced)
        | (BattleStrategy::Aggressive, BattleStrategy::Defensive) => false,
        _ => rng.coin_flip(),
    };
    if attacker_wins {
        attacker.clone()
    } else {
        defender.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn mirror_matches_follow_the_injected_coin() {
        use crate::traits::MockRandomnessProvider;
        let env = Env::default();
        let a = Address::generate(&env);
        let d = Address::generate(&env);
        let heads = MockRandomnessProvider::fixed(1);
        let tails = MockRandomnessProvider::fixed(2);
        let s = BattleStrategy::Balanced;
        assert_eq!(resolve_battle_with(&heads, &a, &d, s, s), a);
        assert_eq!(resolve_battle_with(&tails, &a, &d, s, s), d);
        // The triangle never consults the coin.
        assert_eq!(
            resolve_battle_with(&tails, &a, &d, BattleStrategy::Aggressive, s),
            a
        );
        assert_eq!(
            resolve_battle_with(&heads, &a, &d, s, BattleStrategy::Aggressive),
            d
        );
    }

    #[test]
    fn test_declare_war_validates_stake() {
        let env = Env::default();
        let a = Address::generate(&env);
        let d = Address::generate(&env);
        assert!(declare_war(&env, &a, &d, 500).is_err());
        assert!(declare_war(&env, &a, &d, 1000).is_ok());
    }
}
