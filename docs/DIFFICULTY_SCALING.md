# Difficulty scaling (#737)

`src/difficulty_scaler.rs` keeps the level-based difficulty curve and adds
reward balancing, bounded dynamic adjustment and persisted metrics.

## Level curve

`calculate_difficulty(level)` accepts levels 1–100 and returns:

- `anomaly_count` — 5 at level 1, increasing by 2 per level.
- `rarity_weights` — common/uncommon/rare/epic/legendary weights shifting from
  `60/25/10/4/1` to `10/20/30/25/15` by level 100.
- `difficulty_multiplier` — 100 at level 1, 200 at level 100.
`DifficultyResult` keeps its original three fields so the contract ABI is
unchanged. The separate `reward_multiplier_bps(level)` helper returns 10,000 at
level 1 and decays 40 bps per level (~6,040 at level 100).

`calculate_reward(level, base_reward)` applies that multiplier with saturating
arithmetic, so the growing anomaly count does not cause runaway payouts.
`apply_scaling_to_layout` remains available for callers that only need the
anomaly count.

## Dynamic adjustment

`record_difficulty_outcome(level, won)` stores per-level outcome aggregates:
samples, wins, losses and the last computed adjustment. The controller steers
toward a 70% target win rate (`TARGET_WIN_RATE_BPS`) and caps any single
adjustment at ±10% (`MAX_ADJUSTMENT_BPS`). `calculate_adaptive_difficulty`
applies that adjustment to the anomaly count, clamping it to at least one.

`apply_adaptive_scaling_to_layout` combines the adaptive anomaly count with the
level multiplier for nebula generation callers.

## Metrics

Each recorded outcome emits a `("diff", "sample")` event with the level,
sample count, win rate and adjustment. `diff_metrics(level)` reads the
persisted `DifficultyMetrics`; clients can chart win rate and adjustments per
level over time. A level with no outcomes reports a neutral 50% win rate and no
adjustment, so the pure curve is unchanged until real data exists.

## Contract entry points

`calculate_difficulty`, `apply_scaling_to_layout`, `diff_record_outcome`,
`diff_metrics`, `diff_reward` and `diff_adaptive`.

Errors: `DifficultyError::InvalidLevel` (code 1) for level 0 or > 100.
