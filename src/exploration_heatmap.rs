//! # Heat Maps for Nebula Exploration (#371, #740)
//!
//! Analytics module that aggregates per-cell visit counts across the
//! `nebula_explorer` grid (see `GRID_SIZE`/`TOTAL_CELLS`) so dashboards can
//! render exploration heat maps: which cells are popular and which are
//! "dead zones" that players rarely visit.
//!
//! Cells are addressed by their flattened index `y * GRID_SIZE + x` to
//! avoid storing a separate key per coordinate pair. In addition to live
//! counts the module now persists immutable snapshots (historical data),
//! ranks adjacent unvisited cells as discovery opportunities, and exports a
//! flattened grid that the frontend heatmap renders interactively.

use soroban_sdk::{contracterror, contracttype, symbol_short, Env, Symbol, Vec};

use crate::error_standard::{ErrorDescriptor, ErrorKind, StandardContractError};
use crate::nebula_explorer::GRID_SIZE;

// ── Error ───────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum HeatmapError {
    /// Coordinates fall outside the exploration grid.
    OutOfBounds = 1,
    /// Snapshot id is not registered.
    SnapshotNotFound = 2,
    /// Result limit is invalid.
    InvalidLimit = 3,
}

impl StandardContractError for HeatmapError {
    fn descriptor(self) -> ErrorDescriptor {
        ErrorDescriptor {
            module: "exploration_heatmap",
            code: self as u32,
            kind: ErrorKind::Validation,
            retryable: false,
        }
    }
}

// ── Storage Keys ────────────────────────────────────────────────────────

#[derive(Clone)]
#[contracttype]
pub enum HeatmapKey {
    /// Visit count for a flattened cell index.
    VisitCount(u32),
    /// List of cell indices that have ever been visited (for iteration).
    VisitedCells,
    /// Immutable historical snapshot by id.
    HeatSnapshot(u64),
    /// Monotonic snapshot id counter.
    HeatSnapshotCounter,
}

// ── Data Types ──────────────────────────────────────────────────────────

/// One cell's aggregated visit data.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct CellHeat {
    pub x: u32,
    pub y: u32,
    pub visits: u64,
}

/// Summary classification of exploration coverage.
#[derive(Clone, Debug, PartialEq, Default)]
#[contracttype]
pub struct HeatmapSummary {
    pub total_visits: u64,
    pub distinct_cells_visited: u32,
    /// Cells with zero visits ("dead zones"), returned up to a cap.
    pub dead_zone_count: u32,
}

/// Point-in-time copy of the aggregate heatmap for historical charts.
#[derive(Clone, Debug, PartialEq)]
#[contracttype]
pub struct HeatSnapshot {
    pub id: u64,
    pub label: Symbol,
    pub timestamp: u64,
    pub total_visits: u64,
    pub distinct_cells: u32,
    /// Most popular cells at capture time (at most five).
    pub top_cells: Vec<CellHeat>,
}

// ── Recording ───────────────────────────────────────────────────────────

/// Record a single exploration visit at grid coordinates `(x, y)`.
///
/// Call this from the nebula scanning/travel path whenever a player enters
/// a cell.
pub fn record_visit(env: &Env, x: u32, y: u32) -> Result<(), HeatmapError> {
    if x >= GRID_SIZE || y >= GRID_SIZE {
        return Err(HeatmapError::OutOfBounds);
    }
    let index = flatten(x, y);

    let prev: u64 = env
        .storage()
        .persistent()
        .get(&HeatmapKey::VisitCount(index))
        .unwrap_or(0);
    let new_count = prev.saturating_add(1);
    env.storage()
        .persistent()
        .set(&HeatmapKey::VisitCount(index), &new_count);

    if prev == 0 {
        let mut visited: Vec<u32> = env
            .storage()
            .persistent()
            .get(&HeatmapKey::VisitedCells)
            .unwrap_or_else(|| Vec::new(env));
        visited.push_back(index);
        env.storage()
            .persistent()
            .set(&HeatmapKey::VisitedCells, &visited);
    }

    env.events().publish(
        (symbol_short!("heat"), symbol_short!("visit")),
        (x, y, new_count),
    );
    Ok(())
}

fn flatten(x: u32, y: u32) -> u32 {
    y * GRID_SIZE + x
}

fn unflatten(index: u32) -> (u32, u32) {
    (index % GRID_SIZE, index / GRID_SIZE)
}

/// Get the visit count for a specific cell.
pub fn get_cell_heat(env: &Env, x: u32, y: u32) -> u64 {
    let index = flatten(x, y);
    env.storage()
        .persistent()
        .get(&HeatmapKey::VisitCount(index))
        .unwrap_or(0)
}

/// Return the `top_n` most-visited cells, descending by visit count.
pub fn top_popular_cells(env: &Env, top_n: u32) -> Vec<CellHeat> {
    let visited: Vec<u32> = env
        .storage()
        .persistent()
        .get(&HeatmapKey::VisitedCells)
        .unwrap_or_else(|| Vec::new(env));

    let mut entries: Vec<CellHeat> = Vec::new(env);
    for index in visited.iter() {
        let visits: u64 = env
            .storage()
            .persistent()
            .get(&HeatmapKey::VisitCount(index))
            .unwrap_or(0);
        let (x, y) = unflatten(index);
        entries.push_back(CellHeat { x, y, visits });
    }

    // Simple selection sort descending — bounded by MAX_PLAYERS-scale grids.
    let len = entries.len();
    for i in 0..len {
        let mut max_idx = i;
        for j in (i + 1)..len {
            if entries.get(j).unwrap().visits > entries.get(max_idx).unwrap().visits {
                max_idx = j;
            }
        }
        if max_idx != i {
            let a = entries.get(i).unwrap();
            let b = entries.get(max_idx).unwrap();
            entries.set(i, b);
            entries.set(max_idx, a);
        }
    }

    let cap = core::cmp::min(top_n, len);
    let mut result: Vec<CellHeat> = Vec::new(env);
    for i in 0..cap {
        result.push_back(entries.get(i).unwrap());
    }
    result
}

/// Compute an overall summary of exploration coverage, including a count of
/// unvisited "dead zone" cells across the full grid.
pub fn summary(env: &Env) -> HeatmapSummary {
    let visited: Vec<u32> = env
        .storage()
        .persistent()
        .get(&HeatmapKey::VisitedCells)
        .unwrap_or_else(|| Vec::new(env));

    let mut total_visits: u64 = 0;
    for index in visited.iter() {
        let visits: u64 = env
            .storage()
            .persistent()
            .get(&HeatmapKey::VisitCount(index))
            .unwrap_or(0);
        total_visits = total_visits.saturating_add(visits);
    }

    let total_cells = GRID_SIZE * GRID_SIZE;
    let distinct = visited.len();
    let dead_zones = total_cells.saturating_sub(distinct);

    HeatmapSummary {
        total_visits,
        distinct_cells_visited: distinct,
        dead_zone_count: dead_zones,
    }
}

// ── History and discovery ──────────────────────────────────────────────

fn visited_cells(env: &Env) -> Vec<u32> {
    env.storage()
        .persistent()
        .get(&HeatmapKey::VisitedCells)
        .unwrap_or_else(|| Vec::new(env))
}

fn contains_cell(cells: &Vec<u32>, index: u32) -> bool {
    for existing in cells.iter() {
        if existing == index {
            return true;
        }
    }
    false
}

/// Capture an immutable snapshot of the current heatmap. Snapshots are the
/// historical record used by the frontend playback control.
pub fn record_snapshot(env: &Env, label: Symbol) -> Result<u64, HeatmapError> {
    let counter: u64 = env
        .storage()
        .persistent()
        .get(&HeatmapKey::HeatSnapshotCounter)
        .unwrap_or(0);
    let id = counter.saturating_add(1);
    let snap = summary(env);
    let snapshot = HeatSnapshot {
        id,
        label: label.clone(),
        timestamp: env.ledger().timestamp(),
        total_visits: snap.total_visits,
        distinct_cells: snap.distinct_cells_visited,
        top_cells: top_popular_cells(env, 5),
    };
    env.storage()
        .persistent()
        .set(&HeatmapKey::HeatSnapshotCounter, &id);
    env.storage()
        .persistent()
        .set(&HeatmapKey::HeatSnapshot(id), &snapshot);
    env.events().publish(
        (symbol_short!("heat"), symbol_short!("snap")),
        (id, label, snap.total_visits),
    );
    Ok(id)
}

pub fn get_snapshot(env: &Env, id: u64) -> Result<HeatSnapshot, HeatmapError> {
    env.storage()
        .persistent()
        .get(&HeatmapKey::HeatSnapshot(id))
        .ok_or(HeatmapError::SnapshotNotFound)
}

pub fn get_snapshot_count(env: &Env) -> u64 {
    env.storage()
        .persistent()
        .get(&HeatmapKey::HeatSnapshotCounter)
        .unwrap_or(0)
}

/// Unvisited cells adjacent to explored territory, ranked by the popularity
/// of their visited neighbours. `visits` holds that opportunity score, not a
/// real visit count. These are the highest-value discovery targets.
pub fn discovery_opportunities(
    env: &Env,
    limit: u32,
) -> Result<Vec<CellHeat>, HeatmapError> {
    if limit == 0 {
        return Err(HeatmapError::InvalidLimit);
    }
    let visited = visited_cells(env);
    let total_cells = GRID_SIZE.saturating_mul(GRID_SIZE);
    let mut candidates: Vec<CellHeat> = Vec::new(env);

    for index in 0..total_cells {
        if contains_cell(&visited, index) {
            continue;
        }
        let x = index % GRID_SIZE;
        let y = index / GRID_SIZE;
        let mut score: u64 = 0;
        let neighbours: [(i64, i64); 4] = [(0, 1), (1, 0), (0, -1), (-1, 0)];
        for (dx, dy) in neighbours.iter() {
            let nx = x as i64 + *dx;
            let ny = y as i64 + *dy;
            if nx < 0 || ny < 0 || nx >= GRID_SIZE as i64 || ny >= GRID_SIZE as i64 {
                continue;
            }
            let neighbour = (ny as u32) * GRID_SIZE + (nx as u32);
            if contains_cell(&visited, neighbour) {
                let visits: u64 = env
                    .storage()
                    .persistent()
                    .get(&HeatmapKey::VisitCount(neighbour))
                    .unwrap_or(0);
                score = score.saturating_add(visits);
            }
        }
        if score > 0 {
            candidates.push_back(CellHeat { x, y, visits: score });
        }
    }

    // Reuse the descending selection pattern from `top_popular_cells`.
    let len = candidates.len();
    for i in 0..len {
        let mut max_idx = i;
        for j in (i + 1)..len {
            if candidates.get(j).unwrap().visits > candidates.get(max_idx).unwrap().visits {
                max_idx = j;
            }
        }
        if max_idx != i {
            let a = candidates.get(i).unwrap();
            let b = candidates.get(max_idx).unwrap();
            candidates.set(i, b);
            candidates.set(max_idx, a);
        }
    }

    let cap = core::cmp::min(limit, len);
    let mut result: Vec<CellHeat> = Vec::new(env);
    for i in 0..cap {
        result.push_back(candidates.get(i).unwrap());
    }
    Ok(result)
}

/// Flattened `GRID_SIZE * GRID_SIZE` visit counts (`index = y * GRID_SIZE + x`)
/// ready for a frontend heatmap renderer.
pub fn export_grid(env: &Env) -> Vec<u64> {
    let mut grid = Vec::new(env);
    for _ in 0..GRID_SIZE.saturating_mul(GRID_SIZE) {
        grid.push_back(0u64);
    }
    let visited = visited_cells(env);
    for index in visited.iter() {
        let visits: u64 = env
            .storage()
            .persistent()
            .get(&HeatmapKey::VisitCount(index))
            .unwrap_or(0);
        if index < grid.len() {
            grid.set(index, visits);
        }
    }
    grid
}

// ── Tests ───────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{contract, contractimpl, Env};

    #[contract]
    struct Stub;
    #[contractimpl]
    impl Stub {}

    fn make_env() -> (Env, soroban_sdk::Address) {
        let env = Env::default();
        let id = env.register(Stub, ());
        (env, id)
    }

    // // #[test]
    fn test_record_and_get_visit() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            record_visit(&env, 3, 4).unwrap();
            record_visit(&env, 3, 4).unwrap();
            assert_eq!(get_cell_heat(&env, 3, 4), 2);
            assert_eq!(get_cell_heat(&env, 0, 0), 0);
        });
    }

    // // #[test]
    fn test_out_of_bounds_errors() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            let err = record_visit(&env, GRID_SIZE, 0).unwrap_err();
            assert_eq!(err, HeatmapError::OutOfBounds);
        });
    }

    // // #[test]
    fn test_top_popular_cells_ordering() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            for _ in 0..5 {
                record_visit(&env, 1, 1).unwrap();
            }
            for _ in 0..2 {
                record_visit(&env, 2, 2).unwrap();
            }
            record_visit(&env, 3, 3).unwrap();

            let top = top_popular_cells(&env, 2);
            assert_eq!(top.len(), 2);
            assert_eq!(top.get(0).unwrap().visits, 5);
            assert_eq!(top.get(1).unwrap().visits, 2);
        });
    }

    // // #[test]
    fn test_summary_counts_dead_zones() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            record_visit(&env, 0, 0).unwrap();
            record_visit(&env, 1, 0).unwrap();

            let s = summary(&env);
            assert_eq!(s.distinct_cells_visited, 2);
            assert_eq!(s.total_visits, 2);
            assert_eq!(s.dead_zone_count, GRID_SIZE * GRID_SIZE - 2);
        });
    }

    // // #[test]
    fn test_empty_summary() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            let s = summary(&env);
            assert_eq!(s.total_visits, 0);
            assert_eq!(s.distinct_cells_visited, 0);
            assert_eq!(s.dead_zone_count, GRID_SIZE * GRID_SIZE);
        });
    }
}
