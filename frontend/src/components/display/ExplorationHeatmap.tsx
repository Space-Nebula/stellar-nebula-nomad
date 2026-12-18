import React, { useMemo, useState } from 'react';
import { colors, spacing } from '../../design-system';

/** A grid cell as returned by the contract's `heat_export_grid` / `top_popular_cells`. */
export interface HeatCell {
  x: number;
  y: number;
  visits: number;
}

/** A historical capture returned by `heat_snapshot`. */
export interface HeatSnapshotSummary {
  id: number;
  label: string;
  totalVisits: number;
  distinctCells: number;
}

export interface ExplorationHeatmapProps {
  /** Grid width/height; the contract uses 16 (`nebula_explorer::GRID_SIZE`). */
  gridSize?: number;
  /** Visited cells with their visit counts. */
  cells: HeatCell[];
  /** Unvisited frontier cells ranked by discovery opportunity score. */
  opportunities?: HeatCell[];
  /** Immutable snapshots available for playback. */
  snapshots?: HeatSnapshotSummary[];
  /** Currently selected snapshot id, if any. */
  selectedSnapshotId?: number;
  onCellSelect?: (cell: HeatCell | null) => void;
  onSnapshotSelect?: (id: number) => void;
}

const heatColor = (visits: number, maxVisits: number): string => {
  if (visits <= 0) return colors.surfaceRaised;
  const ratio = Math.min(1, visits / Math.max(1, maxVisits));
  // Cool cyan for quiet cells, hot magenta/red for popular ones.
  const red = Math.round(56 + ratio * 199);
  const green = Math.round(189 - ratio * 139);
  const blue = Math.round(248 - ratio * 190);
  return `rgb(${red}, ${green}, ${blue})`;
};

const cellKey = (x: number, y: number) => `${x}:${y}`;

/**
 * Interactive exploration heatmap: popularity shading, discovery targets,
 * hover/click inspection and snapshot playback (#740).
 */
export const ExplorationHeatmap: React.FC<ExplorationHeatmapProps> = ({
  gridSize = 16,
  cells,
  opportunities = [],
  snapshots = [],
  selectedSnapshotId,
  onCellSelect,
  onSnapshotSelect,
}) => {
  const [selected, setSelected] = useState<HeatCell | null>(null);
  const [hovered, setHovered] = useState<HeatCell | null>(null);

  const cellMap = useMemo(() => {
    const map = new Map<string, HeatCell>();
    cells.forEach((cell) => map.set(cellKey(cell.x, cell.y), cell));
    return map;
  }, [cells]);

  const opportunityMap = useMemo(() => {
    const map = new Map<string, HeatCell>();
    opportunities.forEach((cell) => map.set(cellKey(cell.x, cell.y), cell));
    return map;
  }, [opportunities]);

  const maxVisits = useMemo(
    () => cells.reduce((max, cell) => Math.max(max, cell.visits), 0),
    [cells],
  );

  const totalVisits = useMemo(
    () => cells.reduce((sum, cell) => sum + cell.visits, 0),
    [cells],
  );

  const inspect = hovered ?? selected;
  const inspectedOpportunity = inspect
    ? opportunityMap.get(cellKey(inspect.x, inspect.y))
    : undefined;

  const handleSelect = (cell: HeatCell) => {
    setSelected(cell);
    if (onCellSelect) onCellSelect(cell);
  };

  return (
    <section
      aria-label="Exploration heatmap"
      style={{
        padding: spacing.lg,
        borderRadius: 12,
        background: colors.surface,
        border: `1px solid ${colors.border}`,
        color: colors.text,
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.125rem' }}>Exploration heatmap</h2>
          <p style={{ margin: `${spacing.xs} 0 0 0`, color: colors.textMuted, fontSize: '0.875rem' }}>
            {cells.length} explored cells · {totalVisits.toLocaleString('en-US')} visits · {opportunities.length} discovery targets
          </p>
        </div>
        {snapshots.length > 0 && (
          <label style={{ color: colors.textMuted, fontSize: '0.875rem' }}>
            Historical snapshot:{' '}
            <select
              aria-label="Historical heatmap snapshot"
              value={selectedSnapshotId ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                if (value) onSnapshotSelect?.(Number(value));
              }}
              style={{ background: colors.surfaceRaised, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: 6, padding: spacing.xs }}
            >
              <option value="">Live view</option>
              {snapshots.map((snapshot) => (
                <option key={snapshot.id} value={snapshot.id}>
                  #{snapshot.id} {snapshot.label} ({snapshot.totalVisits} visits)
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) 240px', gap: spacing.lg, marginTop: spacing.md }}>
        <div
          role="grid"
          aria-label={`${gridSize} by ${gridSize} exploration grid`}
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
            gap: 2,
            aspectRatio: '1 / 1',
          }}
        >
          {Array.from({ length: gridSize * gridSize }, (_, index) => {
            const x = index % gridSize;
            const y = Math.floor(index / gridSize);
            const cell = cellMap.get(cellKey(x, y)) ?? { x, y, visits: 0 };
            const opportunity = opportunityMap.get(cellKey(x, y));
            const isSelected = selected?.x === x && selected?.y === y;
            return (
              <button
                key={index}
                type="button"
                role="gridcell"
                aria-label={`Cell ${x}, ${y}: ${cell.visits} visits${opportunity ? '; discovery opportunity' : ''}`}
                title={`(${x}, ${y}) · ${cell.visits} visits${opportunity ? ` · opportunity score ${opportunity.visits}` : ''}`}
                onMouseEnter={() => setHovered(cell)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(cell)}
                onBlur={() => setHovered(null)}
                onClick={() => handleSelect(cell)}
                style={{
                  background: heatColor(cell.visits, maxVisits),
                  border: isSelected
                    ? `2px solid ${colors.text}`
                    : opportunity
                      ? `1px solid ${colors.success}`
                      : `1px solid ${colors.border}`,
                  borderRadius: 2,
                  cursor: 'pointer',
                  minWidth: 0,
                  minHeight: 0,
                  padding: 0,
                }}
              />
            );
          })}
        </div>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: spacing.md }}>
          <div>
            <h3 style={{ fontSize: '0.875rem', margin: `0 0 ${spacing.xs} 0`, color: colors.textMuted }}>
              Intensity
            </h3>
            <div
              aria-label="Heat intensity legend"
              style={{
                height: 10,
                borderRadius: 5,
                background: `linear-gradient(90deg, ${colors.surfaceRaised}, ${colors.primary}, ${colors.danger})`,
                border: `1px solid ${colors.border}`,
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: colors.textMuted }}>
              <span>0</span>
              <span>{maxVisits} visits</span>
            </div>
          </div>

          <div style={{ borderTop: `1px solid ${colors.border}`, paddingTop: spacing.sm }}>
            <h3 style={{ fontSize: '0.875rem', margin: `0 0 ${spacing.xs} 0`, color: colors.textMuted }}>
              Cell inspector
            </h3>
            {inspect ? (
              <dl style={{ margin: 0, fontSize: '0.875rem' }}>
                <dt style={{ color: colors.textMuted }}>Coordinates</dt>
                <dd style={{ margin: 0, fontVariantNumeric: 'tabular-nums' }}>X: {inspect.x} · Y: {inspect.y}</dd>
                <dt style={{ color: colors.textMuted, marginTop: spacing.xs }}>Visits</dt>
                <dd style={{ margin: 0 }}>{inspect.visits}</dd>
                <dt style={{ color: colors.textMuted, marginTop: spacing.xs }}>Discovery score</dt>
                <dd style={{ margin: 0, color: inspectedOpportunity ? colors.success : colors.textMuted }}>
                  {inspectedOpportunity ? inspectedOpportunity.visits : 'Explored'}
                </dd>
              </dl>
            ) : (
              <p style={{ margin: 0, color: colors.textMuted, fontSize: '0.875rem' }}>
                Hover or select a cell to inspect it.
              </p>
            )}
          </div>

          {opportunities.length > 0 && (
            <div style={{ borderTop: `1px solid ${colors.border}`, paddingTop: spacing.sm }}>
              <h3 style={{ fontSize: '0.875rem', margin: `0 0 ${spacing.xs} 0`, color: colors.textMuted }}>
                Discovery opportunities
              </h3>
              <ol style={{ margin: 0, paddingLeft: spacing.lg, fontSize: '0.875rem' }}>
                {opportunities.slice(0, 5).map((cell) => (
                  <li key={cellKey(cell.x, cell.y)}>
                    ({cell.x}, {cell.y}) — score {cell.visits}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
