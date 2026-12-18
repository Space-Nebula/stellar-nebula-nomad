# Exploration heatmap (#740)

`src/exploration_heatmap.rs` aggregates visits over the 16×16 nebula grid
(`GRID_SIZE` from `nebula_explorer`) and now provides history, discovery
opportunities and data for an interactive frontend view.

## On-chain APIs

| Entry point | Purpose |
| --- | --- |
| `heat_record_visit(x, y)` | Increment a cell's visit count; emits `("heat", "visit")`. |
| `heat_export_grid()` | Flattened `GRID_SIZE²` counts (`index = y * GRID_SIZE + x`). |
| `heat_top_cells(n)` | Most visited cells, descending. |
| `heat_summary()` | Total visits, distinct cells, dead-zone count. |
| `heat_opportunities(limit)` | Unvisited cells adjacent to explored territory, ranked by neighbour popularity. The returned `visits` field is an opportunity score. |
| `heat_snapshot(label)` | Immutable point-in-time capture; emits `("heat", "snap")`. |
| `heat_get_snapshot(id)` | Read a stored snapshot. |

Snapshots store the timestamp, totals and five hottest cells, giving the UI a
historical playback path. `get_snapshot_count` reports how many exist.

## Frontend component

`frontend/src/components/display/ExplorationHeatmap.tsx` renders:

- a grid shaded from cool (quiet) to hot (popular),
- green outlines for discovery opportunities,
- hover/focus/click cell inspection with coordinates, visits and opportunity
  score,
- an intensity legend and a snapshot selector for historical playback.

It is exported from `frontend/src/components/index.ts` and can be embedded in
`views/Exploration.tsx` via `heatmapCells`, `heatmapOpportunities`,
`heatmapSnapshots` and the related callbacks. The view only renders the panel
when cell data is supplied, so existing usage is unchanged.

## Error codes

`HeatmapError`: `OutOfBounds` (1), `SnapshotNotFound` (2), `InvalidLimit` (3).
See `docs/ERROR_CODES.md`.
