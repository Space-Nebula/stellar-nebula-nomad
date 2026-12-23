use soroban_sdk::{contracttype, Env, Symbol};

#[contracttype]
#[derive(Clone, Debug)]
pub struct CombatResult {
    pub winner: Symbol,
    pub damage: i128,
    pub timestamp: u64,
}

pub struct PvpCombat;

impl PvpCombat {
    pub fn start_combat(
        env: &Env,
        player1: Symbol,
        player2: Symbol,
    ) -> Result<CombatResult, &'static str> {
        let winner = if player1 == Symbol::new(env, "player1") {
            player1
        } else {
            player2
        };

        let result = CombatResult {
            winner,
            damage: 50,
            timestamp: env.ledger().timestamp(),
        };

        Ok(result)
    }

    pub fn get_combat_winner(env: &Env, combat_id: u64) -> Option<Symbol> {
        env.storage()
            .persistent()
            .get(&Symbol::new(env, &format!("combat_{}", combat_id)))
            .map(|r: CombatResult| r.winner)
    }

    pub fn compare_symbols(env: &Env, sym1: &Symbol, sym2: &Symbol) -> bool {
        sym1 == sym2
    }

    pub fn handle_combat_state(env: &Env, state: Symbol) -> Result<(), &'static str> {
        match state {
            s if s == Symbol::new(env, "active") => Ok(()),
            s if s == Symbol::new(env, "paused") => Ok(()),
            s if s == Symbol::new(env, "ended") => Ok(()),
            _ => Err("Unknown combat state"),
        }
    }
}
