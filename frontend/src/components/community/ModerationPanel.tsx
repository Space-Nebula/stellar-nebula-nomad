import React, { useState } from 'react';
import {
  CommunityRole,
  ContentFlagView,
  UserMuteView,
  canModerateCommunity,
} from '../../utils/community';

export interface ModerationPanelProps {
  userRole: CommunityRole;
  flags: ContentFlagView[];
  mutes: UserMuteView[];
  onResolveFlag: (flagId: string, decision: 'resolved' | 'dismissed', hideTarget: boolean) => void;
  onMuteUser: (userId: string, durationMinutes: number, reason: string) => void;
  onUnmuteUser: (userId: string) => void;
}

export const ModerationPanel: React.FC<ModerationPanelProps> = ({
  userRole,
  flags,
  mutes,
  onResolveFlag,
  onMuteUser,
  onUnmuteUser,
}) => {
  const [targetUser, setTargetUser] = useState('');
  const [duration, setDuration] = useState(60);
  const [reason, setReason] = useState('');

  if (!canModerateCommunity(userRole)) {
    return (
      <div
        role="alert"
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #EF4444',
          borderRadius: '10px',
          padding: '20px',
          color: '#FCA5A5',
        }}
      >
        Moderation controls require moderator or admin privileges.
      </div>
    );
  }

  const openFlags = flags.filter((f) => f.status === 'open');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Mute User Controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!targetUser.trim()) return;
          onMuteUser(targetUser.trim(), duration, reason.trim() || 'Policy violation');
          setTargetUser('');
          setReason('');
        }}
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
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1rem' }}>Mute User</h3>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            aria-label="User ID to mute"
            placeholder="User ID"
            value={targetUser}
            onChange={(e) => setTargetUser(e.target.value)}
            style={{
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
          <input
            aria-label="Mute duration minutes"
            type="number"
            min={1}
            max={43200}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value) || 60)}
            style={{
              width: '100px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px',
            }}
          />
          <input
            aria-label="Mute reason"
            placeholder="Reason for mute"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{
              flex: 1,
              minWidth: '180px',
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
              backgroundColor: '#DC2626',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Apply Mute
          </button>
        </div>
      </form>

      {/* Open Flags Queue */}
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
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1rem' }}>
          Flagged Content Queue ({openFlags.length} open)
        </h3>
        {openFlags.length === 0 ? (
          <div style={{ color: '#94A3B8', fontSize: '0.85rem' }}>No open flags to review.</div>
        ) : (
          openFlags.map((flag) => (
            <div
              key={flag.id}
              style={{
                backgroundColor: '#0F172A',
                border: '1px solid #334155',
                borderRadius: '8px',
                padding: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ color: '#F8FAFC', fontWeight: 600 }}>
                  [{flag.targetType}] {flag.targetId}
                </div>
                <div style={{ color: '#94A3B8', fontSize: '0.82rem' }}>
                  Reported by {flag.reporterId}: {flag.reason}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => onResolveFlag(flag.id, 'resolved', true)}
                  style={{
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Hide & Resolve
                </button>
                <button
                  type="button"
                  onClick={() => onResolveFlag(flag.id, 'dismissed', false)}
                  style={{
                    backgroundColor: '#334155',
                    color: '#F8FAFC',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Active Mutes */}
      <div
        style={{
          backgroundColor: '#1E293B',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1rem' }}>
          Active Mutes ({mutes.length})
        </h3>
        {mutes.length === 0 ? (
          <div style={{ color: '#94A3B8', fontSize: '0.85rem' }}>No users are currently muted.</div>
        ) : (
          mutes.map((m) => (
            <div
              key={m.userId}
              style={{
                backgroundColor: '#0F172A',
                padding: '10px',
                borderRadius: '6px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong style={{ color: '#F8FAFC' }}>{m.userId}</strong>{' '}
                <span style={{ color: '#94A3B8', fontSize: '0.82rem' }}>— {m.reason}</span>
              </div>
              <button
                type="button"
                onClick={() => onUnmuteUser(m.userId)}
                style={{
                  backgroundColor: '#10B981',
                  color: '#0F172A',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '5px 10px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Unmute
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
