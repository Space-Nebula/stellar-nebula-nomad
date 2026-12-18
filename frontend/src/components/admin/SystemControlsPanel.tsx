import React from 'react';
import { AdminRole, FeatureFlagKey, hasAdminPermission } from '../../utils/admin';

export interface SystemControlsPanelProps {
  actorRole: AdminRole;
  featureFlags: Record<FeatureFlagKey, boolean>;
  lastCacheFlushAt: number | null;
  lastHealthStatus: 'healthy' | 'degraded' | 'maintenance';
  onToggleFlag: (flag: FeatureFlagKey, enabled: boolean) => void;
  onTriggerAction: (action: 'flush_cache' | 'run_health_check') => void;
}

const FLAG_LABELS: Record<FeatureFlagKey, string> = {
  nebulaScans: 'Nebula Scanning Engine',
  marketplace: 'Resource Marketplace & DEX',
  pvpCombat: 'PvP Combat Arenas',
  guildWars: 'Guild Wars & Territory Control',
  bridge: 'Ethereum-Stellar Bridge',
};

export const SystemControlsPanel: React.FC<SystemControlsPanelProps> = ({
  actorRole,
  featureFlags,
  lastCacheFlushAt,
  lastHealthStatus,
  onToggleFlag,
  onTriggerAction,
}) => {
  const canControl = hasAdminPermission(actorRole, 'system:control');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ color: '#F8FAFC', fontWeight: 700 }}>Runtime Maintenance Actions</div>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem' }}>
            Current Health: <strong style={{ color: '#10B981' }}>{lastHealthStatus}</strong>
            {lastCacheFlushAt
              ? ` · Last cache flush: ${new Date(lastCacheFlushAt).toLocaleTimeString()}`
              : ''}
          </div>
        </div>
        {canControl && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => onTriggerAction('flush_cache')}
              style={{
                backgroundColor: '#334155',
                color: '#F8FAFC',
                border: 'none',
                borderRadius: '6px',
                padding: '7px 12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Flush Cache
            </button>
            <button
              type="button"
              onClick={() => onTriggerAction('run_health_check')}
              style={{
                backgroundColor: '#2563EB',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '7px 12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Run Health Check
            </button>
          </div>
        )}
      </div>

      <div
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1rem' }}>Subsystem Feature Flags</h3>
        {(Object.keys(FLAG_LABELS) as FeatureFlagKey[]).map((flag) => {
          const enabled = featureFlags[flag];
          return (
            <div
              key={flag}
              style={{
                backgroundColor: '#0F172A',
                borderRadius: '8px',
                padding: '10px 12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ color: '#F8FAFC', fontWeight: 600 }}>{FLAG_LABELS[flag]}</div>
                <div style={{ color: enabled ? '#10B981' : '#EF4444', fontSize: '0.78rem' }}>
                  {enabled ? 'Enabled' : 'Disabled'}
                </div>
              </div>
              <button
                type="button"
                disabled={!canControl}
                onClick={() => onToggleFlag(flag, !enabled)}
                style={{
                  backgroundColor: enabled ? '#7F1D1D' : '#10B981',
                  color: enabled ? '#FCA5A5' : '#0F172A',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '6px 12px',
                  fontWeight: 700,
                  cursor: canControl ? 'pointer' : 'not-allowed',
                  opacity: canControl ? 1 : 0.5,
                }}
              >
                {enabled ? 'Disable' : 'Enable'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
