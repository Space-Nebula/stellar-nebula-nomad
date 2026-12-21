import React, { useMemo, useState } from 'react';
import {
  FeatureFlagConfig,
  FeatureFlagSnapshot,
  FlagStatus,
  evaluateFeatureFlag,
  formatRolloutBps,
} from '../utils/featureFlags';

export interface FeatureFlagDashboardProps {
  snapshot: FeatureFlagSnapshot;
  onSetRolloutBps?: (key: string, rolloutBps: number) => void | Promise<void>;
  onTriggerKillSwitch?: (key: string) => void | Promise<void>;
  onRestoreFlag?: (key: string, rolloutBps: number) => void | Promise<void>;
  onToggleGlobalKillSwitch?: (active: boolean) => void | Promise<void>;
  onUpdateTargeting?: (
    key: string,
    list: 'allowlist' | 'denylist',
    address: string,
    include: boolean
  ) => void | Promise<void>;
}

type DashboardTab = 'flags' | 'evaluator' | 'audit';

const STATUS_BADGE_COLORS: Record<FlagStatus, string> = {
  active: '#22C55E',
  disabled: '#94A3B8',
  killed: '#EF4444',
  archived: '#64748B',
};

const ROLLOUT_PRESETS_BPS = [0, 100, 500, 2_500, 5_000, 10_000];

const panelStyle: React.CSSProperties = {
  background: '#0F172A',
  color: '#E2E8F0',
  border: '1px solid #334155',
  borderRadius: '8px',
  padding: '16px',
  fontFamily: 'system-ui, -apple-system, sans-serif',
};

const cardStyle: React.CSSProperties = {
  background: '#1E293B',
  border: '1px solid #334155',
  borderRadius: '8px',
  padding: '12px',
  marginBottom: '12px',
};

const buttonStyle: React.CSSProperties = {
  background: '#334155',
  color: '#F8FAFC',
  border: '1px solid #475569',
  borderRadius: '6px',
  padding: '6px 10px',
  cursor: 'pointer',
  fontSize: '13px',
};

const dangerButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: '#991B1B',
  borderColor: '#DC2626',
};

/**
 * Admin dashboard for managing feature flag rollouts, targeting lists,
 * A/B experiments, live evaluation simulation, and emergency kill-switches (#723).
 */
export const FeatureFlagDashboard: React.FC<FeatureFlagDashboardProps> = ({
  snapshot,
  onSetRolloutBps,
  onTriggerKillSwitch,
  onRestoreFlag,
  onToggleGlobalKillSwitch,
  onUpdateTargeting,
}) => {
  const [tab, setTab] = useState<DashboardTab>('flags');
  const [statusFilter, setStatusFilter] = useState<FlagStatus | 'all'>('all');
  const [targetAddress, setTargetAddress] = useState<string>('');
  const [evalAddress, setEvalAddress] = useState<string>('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF');

  const flags = useMemo(() => {
    const all = Object.values(snapshot.flags);
    if (statusFilter === 'all') {
      return all;
    }
    return all.filter((f) => f.status === statusFilter);
  }, [snapshot.flags, statusFilter]);

  const auditEntries = snapshot.auditLog ?? [];

  const renderFlagCard = (flag: FeatureFlagConfig) => {
    const canRamp = flag.status !== 'killed' && flag.status !== 'archived';
    return (
      <div key={flag.key} style={cardStyle} data-testid={`flag-card-${flag.key}`}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <strong>{flag.key}</strong>{' '}
            <span
              style={{
                background: STATUS_BADGE_COLORS[flag.status],
                color: '#0F172A',
                borderRadius: '999px',
                padding: '2px 8px',
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
              }}
            >
              {flag.status}
            </span>
            <span style={{ marginLeft: '8px', fontSize: '12px', color: '#94A3B8' }}>
              v{flag.version} • Rollout: {formatRolloutBps(flag.rolloutBps)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {flag.status === 'killed' ? (
              <button
                type="button"
                style={buttonStyle}
                onClick={() => onRestoreFlag?.(flag.key, 500)}
              >
                Restore (5%)
              </button>
            ) : (
              flag.status !== 'archived' && (
                <button
                  type="button"
                  style={dangerButtonStyle}
                  onClick={() => onTriggerKillSwitch?.(flag.key)}
                >
                  Kill Switch
                </button>
              )
            )}
          </div>
        </div>

        {flag.description && (
          <p style={{ margin: '6px 0 10px', fontSize: '13px', color: '#CBD5E1' }}>
            {flag.description}
          </p>
        )}

        {canRamp && (
          <div style={{ marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <label htmlFor={`rollout-${flag.key}`} style={{ fontSize: '12px' }}>
                Rollout:
              </label>
              <input
                id={`rollout-${flag.key}`}
                aria-label={`Rollout percentage for ${flag.key}`}
                type="range"
                min={0}
                max={10_000}
                step={100}
                value={flag.rolloutBps}
                onChange={(e) => onSetRolloutBps?.(flag.key, Number(e.target.value))}
              />
              {ROLLOUT_PRESETS_BPS.map((bps) => (
                <button
                  key={bps}
                  type="button"
                  style={buttonStyle}
                  onClick={() => onSetRolloutBps?.(flag.key, bps)}
                >
                  {formatRolloutBps(bps)}
                </button>
              ))}
            </div>
          </div>
        )}

        {flag.variants.length > 0 && (
          <div style={{ fontSize: '12px', color: '#CBD5E1', marginBottom: '8px' }}>
            <strong>A/B Variants:</strong>{' '}
            {flag.variants.map((v) => `${v.name} (${formatRolloutBps(v.weightBps)})`).join(' / ')}
          </div>
        )}

        <div style={{ fontSize: '12px', color: '#94A3B8', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <span>Allowlist: {flag.allowlist.length}</span>
          <span>Denylist: {flag.denylist.length}</span>
          {onUpdateTargeting && flag.status !== 'archived' && (
            <>
              <button
                type="button"
                style={buttonStyle}
                onClick={() => {
                  if (targetAddress.trim()) {
                    void onUpdateTargeting(flag.key, 'allowlist', targetAddress.trim(), true);
                  }
                }}
              >
                + Allowlist
              </button>
              <button
                type="button"
                style={buttonStyle}
                onClick={() => {
                  if (targetAddress.trim()) {
                    void onUpdateTargeting(flag.key, 'denylist', targetAddress.trim(), true);
                  }
                }}
              >
                + Denylist
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <section style={panelStyle} aria-label="Feature Flag Management Dashboard">
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '14px',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '18px' }}>Feature Flags &amp; Safe Rollouts</h2>
          <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#94A3B8' }}>
            Deterministic hash rollouts, A/B experiments, targeting rules, and instant kill-switches
          </p>
        </div>

        <button
          type="button"
          style={snapshot.globalKillSwitch ? buttonStyle : dangerButtonStyle}
          onClick={() => onToggleGlobalKillSwitch?.(!snapshot.globalKillSwitch)}
        >
          {snapshot.globalKillSwitch ? 'Clear Global Kill-Switch' : 'Engage Global Kill-Switch'}
        </button>
      </header>

      {snapshot.globalKillSwitch && (
        <div
          role="alert"
          style={{
            background: '#7F1D1D',
            border: '1px solid #EF4444',
            borderRadius: '6px',
            padding: '10px 12px',
            marginBottom: '12px',
            fontSize: '13px',
          }}
        >
          <strong>GLOBAL KILL-SWITCH ACTIVE:</strong> All feature flags currently evaluate to
          disabled for every player.
        </div>
      )}

      <nav style={{ display: 'flex', gap: '8px', marginBottom: '14px' }} aria-label="Dashboard tabs">
        {(['flags', 'evaluator', 'audit'] as DashboardTab[]).map((t) => (
          <button
            key={t}
            type="button"
            style={{
              ...buttonStyle,
              background: tab === t ? '#2563EB' : '#1E293B',
            }}
            onClick={() => setTab(t)}
          >
            {t === 'flags' ? 'Flags' : t === 'evaluator' ? 'Live Evaluator' : `Audit (${auditEntries.length})`}
          </button>
        ))}
      </nav>

      {tab === 'flags' && (
        <div>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
            <label htmlFor="ff-status-filter" style={{ fontSize: '13px' }}>
              Filter:
            </label>
            <select
              id="ff-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as FlagStatus | 'all')}
              style={{ ...buttonStyle, background: '#1E293B' }}
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
              <option value="killed">Killed</option>
              <option value="archived">Archived</option>
            </select>

            <input
              type="text"
              aria-label="Target Stellar address"
              placeholder="Target Stellar address for allowlist/denylist"
              value={targetAddress}
              onChange={(e) => setTargetAddress(e.target.value)}
              style={{
                ...buttonStyle,
                background: '#1E293B',
                minWidth: '280px',
                cursor: 'text',
              }}
            />
          </div>

          {flags.length === 0 ? (
            <p style={{ color: '#94A3B8', fontSize: '13px' }}>No feature flags match this filter.</p>
          ) : (
            flags.map(renderFlagCard)
          )}
        </div>
      )}

      {tab === 'evaluator' && (
        <div style={cardStyle}>
          <label htmlFor="ff-eval-subject" style={{ display: 'block', marginBottom: '6px', fontSize: '13px' }}>
            Evaluate all flags for Stellar address:
          </label>
          <input
            id="ff-eval-subject"
            type="text"
            value={evalAddress}
            onChange={(e) => setEvalAddress(e.target.value)}
            style={{
              ...buttonStyle,
              background: '#0F172A',
              width: '100%',
              maxWidth: '520px',
              marginBottom: '12px',
              cursor: 'text',
            }}
          />
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #334155' }}>
                <th style={{ padding: '6px' }}>Flag</th>
                <th style={{ padding: '6px' }}>Enabled</th>
                <th style={{ padding: '6px' }}>Variant</th>
                <th style={{ padding: '6px' }}>Bucket</th>
                <th style={{ padding: '6px' }}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {Object.values(snapshot.flags).map((flag) => {
                const res = evaluateFeatureFlag(snapshot, flag.key, evalAddress);
                return (
                  <tr key={flag.key} style={{ borderBottom: '1px solid #1E293B' }}>
                    <td style={{ padding: '6px' }}>{flag.key}</td>
                    <td style={{ padding: '6px' }}>{res.enabled ? 'Yes' : 'No'}</td>
                    <td style={{ padding: '6px' }}>{res.variant}</td>
                    <td style={{ padding: '6px' }}>{res.bucketBps} bps</td>
                    <td style={{ padding: '6px' }}>{res.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div style={cardStyle}>
          {auditEntries.length === 0 ? (
            <p style={{ color: '#94A3B8', fontSize: '13px' }}>No audit entries recorded yet.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '13px' }}>
              {auditEntries.map((entry) => (
                <li
                  key={entry.id}
                  style={{
                    padding: '6px 0',
                    borderBottom: '1px solid #334155',
                  }}
                >
                  <strong>#{entry.id}</strong> [{entry.action}] <code>{entry.flagKey}</code> →{' '}
                  {entry.status} ({formatRolloutBps(entry.rolloutBps)}) by {entry.actor}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
