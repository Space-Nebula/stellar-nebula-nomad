import React, { useState } from 'react';
import {
  AdminRole,
  RuntimeConfigView,
  hasAdminPermission,
  validateRuntimeConfig,
} from '../../utils/admin';

export interface ConfigManagementPanelProps {
  config: RuntimeConfigView;
  history: RuntimeConfigView[];
  actorRole: AdminRole;
  onSaveConfig: (next: RuntimeConfigView, reason: string) => void;
  onRollback: (revision: number, reason: string) => void;
}

export const ConfigManagementPanel: React.FC<ConfigManagementPanelProps> = ({
  config,
  history,
  actorRole,
  onSaveConfig,
  onRollback,
}) => {
  const [draft, setDraft] = useState<RuntimeConfigView>(config);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canWrite = hasAdminPermission(actorRole, 'config:write');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const validationErr = validateRuntimeConfig(draft);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    onSaveConfig(draft, reason.trim() || 'Runtime parameter update');
    setReason('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <form
        onSubmit={handleSubmit}
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, color: '#F8FAFC' }}>
            Runtime Configuration (Rev {config.revision})
          </h3>
          <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>
            Last updated by {config.updatedBy}
          </span>
        </div>

        {error && (
          <div role="alert" style={{ color: '#FCA5A5', backgroundColor: '#7F1D1D', padding: '8px 12px', borderRadius: '6px', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem', color: '#94A3B8' }}>
            Max Batch Size (1–1000)
            <input
              type="number"
              aria-label="Max Batch Size"
              disabled={!canWrite}
              value={draft.maxBatchSize}
              onChange={(e) => setDraft({ ...draft, maxBatchSize: Number(e.target.value) })}
              style={{ backgroundColor: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: '6px', padding: '8px' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem', color: '#94A3B8' }}>
            Gas Price Ceiling
            <input
              type="number"
              aria-label="Gas Price Ceiling"
              disabled={!canWrite}
              value={draft.gasPriceCeiling}
              onChange={(e) => setDraft({ ...draft, gasPriceCeiling: Number(e.target.value) })}
              style={{ backgroundColor: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: '6px', padding: '8px' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem', color: '#94A3B8' }}>
            Rate Limit / Minute
            <input
              type="number"
              aria-label="Rate Limit Per Minute"
              disabled={!canWrite}
              value={draft.rateLimitPerMinute}
              onChange={(e) => setDraft({ ...draft, rateLimitPerMinute: Number(e.target.value) })}
              style={{ backgroundColor: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: '6px', padding: '8px' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem', color: '#94A3B8' }}>
            Reward Multiplier (BPS)
            <input
              type="number"
              aria-label="Reward Multiplier BPS"
              disabled={!canWrite}
              value={draft.rewardMultiplierBps}
              onChange={(e) => setDraft({ ...draft, rewardMultiplierBps: Number(e.target.value) })}
              style={{ backgroundColor: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: '6px', padding: '8px' }}
            />
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem', color: '#94A3B8' }}>
          Maintenance Banner
          <input
            aria-label="Maintenance Banner"
            disabled={!canWrite}
            value={draft.maintenanceBanner}
            onChange={(e) => setDraft({ ...draft, maintenanceBanner: e.target.value })}
            placeholder="Optional announcement banner..."
            style={{ backgroundColor: '#0F172A', color: '#F8FAFC', border: '1px solid #334155', borderRadius: '6px', padding: '8px' }}
          />
        </label>

        {canWrite && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              aria-label="Configuration change reason"
              placeholder="Audit reason for config change..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{
                flex: 1,
                minWidth: '200px',
                backgroundColor: '#0F172A',
                color: '#F8FAFC',
                border: '1px solid #334155',
                borderRadius: '6px',
                padding: '8px',
              }}
            />
            <button
              type="submit"
              style={{
                backgroundColor: '#2563EB',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 16px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Save Configuration
            </button>
          </div>
        )}
      </form>

      {history.length > 1 && canWrite && (
        <div
          style={{
            backgroundColor: '#1E293B',
            border: '1px solid #334155',
            borderRadius: '10px',
            padding: '16px',
          }}
        >
          <h4 style={{ margin: '0 0 10px 0', color: '#F8FAFC' }}>Configuration Revision History</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {history.slice(0, -1).reverse().map((rev) => (
              <div
                key={rev.revision}
                style={{
                  backgroundColor: '#0F172A',
                  padding: '10px',
                  borderRadius: '6px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ color: '#CBD5E1', fontSize: '0.84rem' }}>
                  Rev {rev.revision} · Batch {rev.maxBatchSize} · Rate {rev.rateLimitPerMinute}/m ·
                  by {rev.updatedBy}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onRollback(rev.revision, `Rollback to revision ${rev.revision}`);
                    setDraft(rev);
                  }}
                  style={{
                    backgroundColor: '#334155',
                    color: '#F8FAFC',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  Rollback to Rev {rev.revision}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
