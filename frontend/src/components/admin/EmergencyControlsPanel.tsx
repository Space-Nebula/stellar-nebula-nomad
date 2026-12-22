import React, { useState } from 'react';
import {
  AdminRole,
  CircuitBreakerState,
  CircuitBreakerSubsystem,
  EmergencyStatusView,
  hasAdminPermission,
} from '../../utils/admin';

export interface EmergencyControlsPanelProps {
  actorRole: AdminRole;
  status: EmergencyStatusView;
  onPause: (reason: string) => void;
  onScheduleUnpause: (reason: string) => void;
  onUnpause: (reason: string, force: boolean) => void;
  onSetCircuitBreaker: (
    subsystem: CircuitBreakerSubsystem,
    state: CircuitBreakerState,
    reason: string,
  ) => void;
}

export const EmergencyControlsPanel: React.FC<EmergencyControlsPanelProps> = ({
  actorRole,
  status,
  onPause,
  onScheduleUnpause,
  onUnpause,
  onSetCircuitBreaker,
}) => {
  const [reason, setReason] = useState('');
  const [confirmPause, setConfirmPause] = useState(false);

  const canPause = hasAdminPermission(actorRole, 'emergency:pause');
  const canUnpause = hasAdminPermission(actorRole, 'emergency:unpause');
  const canTrip = hasAdminPermission(actorRole, 'emergency:circuit_breaker');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Global Emergency Pause Card */}
      <div
        role="region"
        aria-label="Global Emergency Controls"
        style={{
          backgroundColor: status.paused ? 'rgba(220, 38, 38, 0.14)' : '#1E293B',
          border: `2px solid ${status.paused ? '#EF4444' : '#334155'}`,
          borderRadius: '12px',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ margin: 0, color: status.paused ? '#FCA5A5' : '#F8FAFC' }}>
              Global Emergency Pause: {status.paused ? 'PAUSED' : 'OPERATIONAL'}
            </h3>
            <div style={{ color: '#94A3B8', fontSize: '0.82rem', marginTop: '4px' }}>
              {status.paused
                ? `Paused by ${status.pausedBy}: ${status.pauseReason}`
                : 'All contract and platform mutations are currently accepting traffic.'}
            </div>
          </div>
        </div>

        {(canPause || canUnpause) && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              aria-label="Emergency action reason"
              placeholder="Mandatory incident / audit reason..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{
                flex: 1,
                minWidth: '220px',
                backgroundColor: '#0F172A',
                color: '#F8FAFC',
                border: '1px solid #334155',
                borderRadius: '6px',
                padding: '8px 10px',
              }}
            />

            {!status.paused && canPause && (
              <button
                type="button"
                onClick={() => {
                  if (!confirmPause) {
                    setConfirmPause(true);
                    return;
                  }
                  if (reason.trim().length >= 5) {
                    onPause(reason.trim());
                    setConfirmPause(false);
                    setReason('');
                  }
                }}
                style={{
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {confirmPause ? 'Confirm Emergency Pause' : 'Pause System'}
              </button>
            )}

            {status.paused && canUnpause && (
              <>
                <button
                  type="button"
                  onClick={() => onScheduleUnpause(reason.trim() || 'Recovery verified')}
                  style={{
                    backgroundColor: '#F59E0B',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Schedule Delayed Unpause
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUnpause(
                      reason.trim() || 'Incident resolved',
                      actorRole === 'super_admin',
                    )
                  }
                  style={{
                    backgroundColor: '#10B981',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 14px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {actorRole === 'super_admin' ? 'Force Unpause' : 'Execute Unpause'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Circuit Breakers */}
      <div
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '12px',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.05rem' }}>
          Subsystem Circuit Breakers
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
          {(Object.keys(status.circuitBreakers) as CircuitBreakerSubsystem[]).map((sub) => {
            const entry = status.circuitBreakers[sub];
            const isOpen = entry.state === 'open';
            return (
              <div
                key={sub}
                style={{
                  backgroundColor: '#0F172A',
                  border: `1px solid ${isOpen ? '#EF4444' : '#334155'}`,
                  borderRadius: '8px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: '#F8FAFC', textTransform: 'uppercase' }}>{sub}</strong>
                  <span
                    style={{
                      color: isOpen ? '#EF4444' : entry.state === 'half_open' ? '#F59E0B' : '#10B981',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                    }}
                  >
                    {entry.state.toUpperCase()}
                  </span>
                </div>
                <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>{entry.reason}</div>
                {canTrip && (
                  <button
                    type="button"
                    onClick={() =>
                      onSetCircuitBreaker(
                        sub,
                        isOpen ? 'closed' : 'open',
                        reason.trim() || (isOpen ? 'Circuit reset to closed' : 'Tripped by operator'),
                      )
                    }
                    style={{
                      backgroundColor: isOpen ? '#10B981' : '#DC2626',
                      color: isOpen ? '#0F172A' : '#FFFFFF',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isOpen ? `Reset ${sub}` : `Trip ${sub}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
