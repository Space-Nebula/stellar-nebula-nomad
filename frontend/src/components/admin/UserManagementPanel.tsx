import React, { useMemo, useState } from 'react';
import {
  AdminRole,
  ManagedUserStatus,
  ManagedUserView,
  hasAdminPermission,
} from '../../utils/admin';

export interface UserManagementPanelProps {
  users: ManagedUserView[];
  actorRole: AdminRole;
  onUpdateStatus: (userId: string, status: ManagedUserStatus, reason: string) => void;
  onAssignRole: (userId: string, role: AdminRole | 'player', reason: string) => void;
  onResetRateLimits: (userId: string) => void;
}

export const UserManagementPanel: React.FC<UserManagementPanelProps> = ({
  users,
  actorRole,
  onUpdateStatus,
  onAssignRole,
  onResetRateLimits,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ManagedUserStatus | 'all'>('all');
  const [reason, setReason] = useState('Policy enforcement');

  const canWriteUsers = hasAdminPermission(actorRole, 'users:write');
  const canManageRbac = hasAdminPermission(actorRole, 'rbac:manage');

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => (statusFilter === 'all' ? true : u.status === statusFilter))
      .filter((u) =>
        q
          ? u.displayName.toLowerCase().includes(q) ||
            u.userId.toLowerCase().includes(q) ||
            u.walletAddress.toLowerCase().includes(q)
          : true,
      );
  }, [users, search, statusFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="search"
          aria-label="Search users"
          placeholder="Search user ID, name, or wallet..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            flex: 1,
            minWidth: '200px',
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '8px 12px',
          }}
        />
        <select
          aria-label="Filter user status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ManagedUserStatus | 'all')}
          style={{
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '8px',
          }}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="banned">Banned</option>
        </select>
        {canWriteUsers && (
          <input
            aria-label="User action reason"
            placeholder="Audit reason..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{
              width: '220px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '8px 10px',
            }}
          />
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {visible.map((user) => (
          <div
            key={user.userId}
            style={{
              backgroundColor: '#1E293B',
              border: '1px solid #334155',
              borderRadius: '10px',
              padding: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ color: '#F8FAFC', fontWeight: 700 }}>
                {user.displayName}{' '}
                <span style={{ color: '#38BDF8', fontSize: '0.8rem' }}>({user.role})</span>
              </div>
              <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>
                {user.userId} · {user.walletAddress.slice(0, 8)}…{user.walletAddress.slice(-4)} ·
                Status:{' '}
                <strong
                  style={{
                    color:
                      user.status === 'active'
                        ? '#10B981'
                        : user.status === 'suspended'
                          ? '#F59E0B'
                          : '#EF4444',
                  }}
                >
                  {user.status}
                </strong>{' '}
                · Strikes: {user.rateLimitStrikes}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              {canManageRbac && (
                <select
                  aria-label={`Role for ${user.userId}`}
                  value={user.role}
                  onChange={(e) =>
                    onAssignRole(
                      user.userId,
                      e.target.value as AdminRole | 'player',
                      reason || 'Role updated by super_admin',
                    )
                  }
                  style={{
                    backgroundColor: '#0F172A',
                    color: '#F8FAFC',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    padding: '5px 8px',
                    fontSize: '0.8rem',
                  }}
                >
                  <option value="player">player</option>
                  <option value="viewer">viewer</option>
                  <option value="analyst">analyst</option>
                  <option value="moderator">moderator</option>
                  <option value="admin">admin</option>
                  <option value="super_admin">super_admin</option>
                </select>
              )}

              {canWriteUsers && (
                <>
                  {user.status !== 'active' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(user.userId, 'active', reason)}
                      style={{
                        backgroundColor: '#10B981',
                        color: '#0F172A',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      Restore
                    </button>
                  )}
                  {user.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(user.userId, 'suspended', reason)}
                      style={{
                        backgroundColor: '#F59E0B',
                        color: '#0F172A',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      Suspend
                    </button>
                  )}
                  {user.status !== 'banned' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(user.userId, 'banned', reason)}
                      style={{
                        backgroundColor: '#DC2626',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      Ban
                    </button>
                  )}
                  {user.rateLimitStrikes > 0 && (
                    <button
                      type="button"
                      onClick={() => onResetRateLimits(user.userId)}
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
                      Clear Strikes
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
