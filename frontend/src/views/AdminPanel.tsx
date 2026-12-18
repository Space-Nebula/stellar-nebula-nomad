import React, { useState } from 'react';
import {
  AdminAuditEntryView,
  AdminRole,
  CircuitBreakerState,
  CircuitBreakerSubsystem,
  EmergencyStatusView,
  FeatureFlagKey,
  ManagedUserView,
  ModerationQueueItemView,
  RuntimeConfigView,
  hasAdminPermission,
  isAdminRole,
} from '../utils/admin';
import { UserManagementPanel } from '../components/admin/UserManagementPanel';
import { ModerationQueuePanel } from '../components/admin/ModerationQueuePanel';
import { ConfigManagementPanel } from '../components/admin/ConfigManagementPanel';
import { SystemControlsPanel } from '../components/admin/SystemControlsPanel';
import { EmergencyControlsPanel } from '../components/admin/EmergencyControlsPanel';

export type AdminTab =
  | 'overview'
  | 'users'
  | 'moderation'
  | 'config'
  | 'system'
  | 'emergency'
  | 'audit';

export interface AdminPanelProps {
  actorId?: string;
  userRole: string;
  initialTab?: AdminTab;
}

const NOW = Date.now();

const SEED_USERS: ManagedUserView[] = [
  {
    userId: 'usr-nova',
    walletAddress: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN',
    displayName: 'Commander Nova',
    role: 'admin',
    status: 'active',
    shipsOwned: 6,
    reputation: 420,
    rateLimitStrikes: 0,
  },
  {
    userId: 'usr-vega',
    walletAddress: 'GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST6DUXR',
    displayName: 'Pilot Vega',
    role: 'moderator',
    status: 'active',
    shipsOwned: 4,
    reputation: 310,
    rateLimitStrikes: 1,
  },
  {
    userId: 'usr-drifter',
    walletAddress: 'GCX2ENOV5JE6G4M4K3V2X7F2N2J4K3P5Q6R7S8T9U0V1W2X3Y4Z5ABCD',
    displayName: 'Sector Drifter',
    role: 'player',
    status: 'active',
    shipsOwned: 2,
    reputation: 85,
    rateLimitStrikes: 3,
  },
];

const SEED_MODERATION: ModerationQueueItemView[] = [
  {
    id: 'mq-1',
    contentType: 'thread',
    targetId: 'thr-88',
    authorId: 'usr-drifter',
    reportedBy: 'usr-vega',
    reason: 'Suspicious off-platform token swap link',
    severity: 'high',
    status: 'pending',
    createdAt: NOW - 1_800_000,
  },
  {
    id: 'mq-2',
    contentType: 'guide',
    targetId: 'cnt-14',
    authorId: 'usr-nova',
    reportedBy: 'usr-drifter',
    reason: 'Outdated fuel yield ratio',
    severity: 'low',
    status: 'pending',
    createdAt: NOW - 5_400_000,
  },
];

const SEED_CONFIG: RuntimeConfigView = {
  revision: 1,
  maxBatchSize: 100,
  gasPriceCeiling: 1_000_000,
  defaultTtlLedgers: 518_400,
  rateLimitPerMinute: 120,
  rewardMultiplierBps: 10_000,
  maintenanceBanner: '',
  registrationEnabled: true,
  tradingEnabled: true,
  updatedAt: NOW - 86_400_000,
  updatedBy: 'system-bootstrap',
};

function makeInitialEmergency(): EmergencyStatusView {
  const breaker = (subsystem: CircuitBreakerSubsystem) => ({
    subsystem,
    state: 'closed' as CircuitBreakerState,
    reason: 'Nominal operation',
    updatedBy: 'system-bootstrap',
    updatedAt: NOW,
  });
  return {
    paused: false,
    pauseReason: null,
    pausedBy: null,
    pausedAt: null,
    unpauseScheduledAt: null,
    unpauseDelaySec: 3_600,
    circuitBreakers: {
      trading: breaker('trading'),
      minting: breaker('minting'),
      bridge: breaker('bridge'),
      staking: breaker('staking'),
      pvp: breaker('pvp'),
    },
  };
}

const AdminPanelContent: React.FC<{
  actorId: string;
  actorRole: AdminRole;
  initialTab: AdminTab;
}> = ({ actorId, actorRole, initialTab }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [users, setUsers] = useState<ManagedUserView[]>(SEED_USERS);
  const [queue, setQueue] = useState<ModerationQueueItemView[]>(SEED_MODERATION);
  const [configHistory, setConfigHistory] = useState<RuntimeConfigView[]>([SEED_CONFIG]);
  const [featureFlags, setFeatureFlags] = useState<Record<FeatureFlagKey, boolean>>({
    nebulaScans: true,
    marketplace: true,
    pvpCombat: true,
    guildWars: true,
    bridge: true,
  });
  const [lastCacheFlushAt, setLastCacheFlushAt] = useState<number | null>(null);
  const [lastHealthStatus, setLastHealthStatus] = useState<'healthy' | 'degraded' | 'maintenance'>(
    'healthy',
  );
  const [emergency, setEmergency] = useState<EmergencyStatusView>(makeInitialEmergency);
  const [auditLog, setAuditLog] = useState<AdminAuditEntryView[]>([]);

  const currentConfig = configHistory[configHistory.length - 1];

  const appendAudit = (
    category: AdminAuditEntryView['category'],
    action: string,
    target: string,
    severity: AdminAuditEntryView['severity'],
    reason: string,
  ) => {
    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}-${prev.length + 1}`,
        timestamp: Date.now(),
        actorId,
        actorRole,
        category,
        action,
        target,
        severity,
        reason,
      },
      ...prev,
    ]);
  };

  const tabs: Array<{ id: AdminTab; label: string; visible: boolean }> = [
    { id: 'overview', label: 'Analytics Overview', visible: hasAdminPermission(actorRole, 'analytics:read') },
    { id: 'users', label: `Users (${users.length})`, visible: hasAdminPermission(actorRole, 'users:read') },
    {
      id: 'moderation',
      label: `Moderation (${queue.filter((q) => q.status === 'pending').length})`,
      visible: hasAdminPermission(actorRole, 'moderation:read'),
    },
    { id: 'config', label: 'Configuration', visible: hasAdminPermission(actorRole, 'config:read') },
    { id: 'system', label: 'System Controls', visible: hasAdminPermission(actorRole, 'system:control') },
    {
      id: 'emergency',
      label: emergency.paused ? 'Emergency (PAUSED)' : 'Emergency Controls',
      visible:
        hasAdminPermission(actorRole, 'emergency:pause') ||
        hasAdminPermission(actorRole, 'emergency:circuit_breaker'),
    },
    { id: 'audit', label: `Audit Trail (${auditLog.length})`, visible: hasAdminPermission(actorRole, 'audit:read') },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);

  return (
    <div
      style={{
        maxWidth: '1240px',
        margin: '0 auto',
        padding: '24px 16px',
        color: '#F8FAFC',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          borderBottom: '1px solid #334155',
          paddingBottom: '16px',
          marginBottom: '18px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.7rem', fontWeight: 800 }}>
            Operations Admin Panel
          </h1>
          <div style={{ color: '#94A3B8', fontSize: '0.85rem', marginTop: '4px' }}>
            RBAC Role: <strong style={{ color: '#38BDF8' }}>{actorRole}</strong> · Operator:{' '}
            <strong>{actorId}</strong>
          </div>
        </div>
        {emergency.paused && (
          <div
            role="status"
            style={{
              backgroundColor: '#7F1D1D',
              color: '#FCA5A5',
              border: '1px solid #EF4444',
              borderRadius: '8px',
              padding: '6px 12px',
              fontWeight: 800,
              fontSize: '0.84rem',
            }}
          >
            SYSTEM PAUSED — {emergency.pauseReason}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px' }}
      >
        {visibleTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              style={{
                backgroundColor: active
                  ? tab.id === 'emergency'
                    ? '#DC2626'
                    : '#2563EB'
                  : '#1E293B',
                color: '#FFFFFF',
                border: '1px solid #334155',
                borderRadius: '8px',
                padding: '8px 14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '14px',
          }}
        >
          <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '10px', border: '1px solid #334155' }}>
            <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>System Status</div>
            <div style={{ color: emergency.paused ? '#EF4444' : '#10B981', fontSize: '1.35rem', fontWeight: 800 }}>
              {emergency.paused ? 'PAUSED' : lastHealthStatus.toUpperCase()}
            </div>
          </div>
          <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '10px', border: '1px solid #334155' }}>
            <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>Daily Active Users</div>
            <div style={{ color: '#38BDF8', fontSize: '1.35rem', fontWeight: 800 }}>4,210</div>
          </div>
          <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '10px', border: '1px solid #334155' }}>
            <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>Total Value Locked</div>
            <div style={{ color: '#A855F7', fontSize: '1.35rem', fontWeight: 800 }}>8.75M XLM</div>
          </div>
          <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '10px', border: '1px solid #334155' }}>
            <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>Pending Moderation Items</div>
            <div style={{ color: '#F59E0B', fontSize: '1.35rem', fontWeight: 800 }}>
              {queue.filter((q) => q.status === 'pending').length}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'users' && hasAdminPermission(actorRole, 'users:read') && (
        <UserManagementPanel
          users={users}
          actorRole={actorRole}
          onUpdateStatus={(userId, status, reason) => {
            setUsers((prev) =>
              prev.map((u) => (u.userId === userId ? { ...u, status, statusReason: reason } : u)),
            );
            appendAudit('user', `user_status_${status}`, userId, status === 'banned' ? 'critical' : 'warning', reason);
          }}
          onAssignRole={(userId, role, reason) => {
            setUsers((prev) => prev.map((u) => (u.userId === userId ? { ...u, role } : u)));
            appendAudit('rbac', `assign_role_${role}`, userId, 'warning', reason);
          }}
          onResetRateLimits={(userId) => {
            setUsers((prev) =>
              prev.map((u) => (u.userId === userId ? { ...u, rateLimitStrikes: 0 } : u)),
            );
            appendAudit('user', 'reset_rate_limits', userId, 'info', 'Cleared strikes');
          }}
        />
      )}

      {activeTab === 'moderation' && hasAdminPermission(actorRole, 'moderation:read') && (
        <ModerationQueuePanel
          items={queue}
          actorRole={actorRole}
          onReviewItem={(itemId, decision, note) => {
            setQueue((prev) =>
              prev.map((item) =>
                item.id === itemId
                  ? { ...item, status: decision, reviewedBy: actorId, reviewNote: note }
                  : item,
              ),
            );
            appendAudit(
              'moderation',
              `moderation_${decision}`,
              itemId,
              decision === 'escalated' ? 'warning' : 'info',
              note,
            );
          }}
        />
      )}

      {activeTab === 'config' && hasAdminPermission(actorRole, 'config:read') && (
        <ConfigManagementPanel
          config={currentConfig}
          history={configHistory}
          actorRole={actorRole}
          onSaveConfig={(next, reason) => {
            const committed: RuntimeConfigView = {
              ...next,
              revision: currentConfig.revision + 1,
              updatedAt: Date.now(),
              updatedBy: actorId,
            };
            setConfigHistory((prev) => [...prev, committed]);
            appendAudit('config', 'update_config', `rev_${committed.revision}`, 'warning', reason);
          }}
          onRollback={(revision, reason) => {
            const target = configHistory.find((c) => c.revision === revision);
            if (!target) return;
            const restored: RuntimeConfigView = {
              ...target,
              revision: currentConfig.revision + 1,
              updatedAt: Date.now(),
              updatedBy: actorId,
            };
            setConfigHistory((prev) => [...prev, restored]);
            appendAudit('config', 'rollback_config', `rev_${revision}`, 'warning', reason);
          }}
        />
      )}

      {activeTab === 'system' && hasAdminPermission(actorRole, 'system:control') && (
        <SystemControlsPanel
          actorRole={actorRole}
          featureFlags={featureFlags}
          lastCacheFlushAt={lastCacheFlushAt}
          lastHealthStatus={lastHealthStatus}
          onToggleFlag={(flag, enabled) => {
            setFeatureFlags((prev) => ({ ...prev, [flag]: enabled }));
            appendAudit(
              'system',
              'toggle_feature_flag',
              flag,
              'warning',
              `Set ${flag}=${String(enabled)}`,
            );
          }}
          onTriggerAction={(action) => {
            if (action === 'flush_cache') setLastCacheFlushAt(Date.now());
            if (action === 'run_health_check') {
              setLastHealthStatus(emergency.paused ? 'maintenance' : 'healthy');
            }
            appendAudit('system', action, 'platform-runtime', 'info', `Executed ${action}`);
          }}
        />
      )}

      {activeTab === 'emergency' &&
        (hasAdminPermission(actorRole, 'emergency:pause') ||
          hasAdminPermission(actorRole, 'emergency:circuit_breaker')) && (
          <EmergencyControlsPanel
            actorRole={actorRole}
            status={emergency}
            onPause={(reason) => {
              setEmergency((prev) => ({
                ...prev,
                paused: true,
                pauseReason: reason,
                pausedBy: actorId,
                pausedAt: Date.now(),
              }));
              setLastHealthStatus('maintenance');
              appendAudit('emergency', 'emergency_pause', 'global_contract_runtime', 'critical', reason);
            }}
            onScheduleUnpause={(reason) => {
              setEmergency((prev) => ({
                ...prev,
                unpauseScheduledAt: Date.now() + prev.unpauseDelaySec * 1_000,
              }));
              appendAudit('emergency', 'schedule_unpause', 'global_contract_runtime', 'warning', reason);
            }}
            onUnpause={(reason, force) => {
              setEmergency((prev) => ({
                ...prev,
                paused: false,
                pauseReason: null,
                pausedBy: null,
                pausedAt: null,
                unpauseScheduledAt: null,
              }));
              setLastHealthStatus('healthy');
              appendAudit(
                'emergency',
                force ? 'emergency_unpause_forced' : 'emergency_unpause',
                'global_contract_runtime',
                'critical',
                reason,
              );
            }}
            onSetCircuitBreaker={(subsystem, state, reason) => {
              setEmergency((prev) => ({
                ...prev,
                circuitBreakers: {
                  ...prev.circuitBreakers,
                  [subsystem]: {
                    subsystem,
                    state,
                    reason,
                    updatedBy: actorId,
                    updatedAt: Date.now(),
                  },
                },
              }));
              appendAudit(
                'emergency',
                `circuit_breaker_${state}`,
                subsystem,
                state === 'open' ? 'critical' : 'warning',
                reason,
              );
            }}
          />
        )}

      {activeTab === 'audit' && hasAdminPermission(actorRole, 'audit:read') && (
        <div
          style={{
            backgroundColor: '#1E293B',
            border: '1px solid #334155',
            borderRadius: '10px',
            padding: '16px',
          }}
        >
          <h3 style={{ margin: '0 0 12px 0', color: '#F8FAFC' }}>Immutable Audit Trail</h3>
          {auditLog.length === 0 ? (
            <div style={{ color: '#94A3B8', fontSize: '0.85rem' }}>
              No operator actions recorded in this session yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {auditLog.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    backgroundColor: '#0F172A',
                    borderRadius: '6px',
                    padding: '10px',
                    fontSize: '0.83rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong
                      style={{
                        color:
                          entry.severity === 'critical'
                            ? '#EF4444'
                            : entry.severity === 'warning'
                              ? '#F59E0B'
                              : '#38BDF8',
                      }}
                    >
                      [{entry.category.toUpperCase()}] {entry.action}
                    </strong>{' '}
                    on <code>{entry.target}</code> — {entry.reason}
                  </div>
                  <span style={{ color: '#94A3B8' }}>
                    {entry.actorId} ({entry.actorRole})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const AdminPanel: React.FC<AdminPanelProps> = ({
  actorId = 'admin-operator',
  userRole,
  initialTab = 'overview',
}) => {
  if (!isAdminRole(userRole)) {
    return (
      <div
        role="alert"
        style={{
          padding: '40px 20px',
          textAlign: 'center',
          color: '#FCA5A5',
          backgroundColor: '#1E293B',
          borderRadius: '12px',
          margin: '24px auto',
          maxWidth: '520px',
          border: '1px solid #EF4444',
        }}
      >
        <h2 style={{ margin: '0 0 8px 0', fontSize: '1.25rem' }}>Admin Access Denied</h2>
        <p style={{ margin: 0, color: '#94A3B8', fontSize: '0.9rem' }}>
          Role &ldquo;{userRole}&rdquo; does not have permission to access the Operations Admin Panel.
        </p>
      </div>
    );
  }

  return <AdminPanelContent actorId={actorId} actorRole={userRole} initialTab={initialTab} />;
};
