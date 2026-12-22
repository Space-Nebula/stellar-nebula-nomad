import React, { useState } from 'react';
import {
  AdminRole,
  ModerationQueueItemView,
  ModerationQueueStatus,
  hasAdminPermission,
} from '../../utils/admin';

export interface ModerationQueuePanelProps {
  items: ModerationQueueItemView[];
  actorRole: AdminRole;
  onReviewItem: (
    itemId: string,
    decision: Exclude<ModerationQueueStatus, 'pending'>,
    note: string,
  ) => void;
}

export const ModerationQueuePanel: React.FC<ModerationQueuePanelProps> = ({
  items,
  actorRole,
  onReviewItem,
}) => {
  const [filter, setFilter] = useState<ModerationQueueStatus | 'all'>('pending');
  const [note, setNote] = useState('Reviewed per community safety policy');
  const canModerate = hasAdminPermission(actorRole, 'moderation:write');

  const visible = items.filter((i) => (filter === 'all' ? true : i.status === filter));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {(['pending', 'escalated', 'approved', 'rejected', 'all'] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setFilter(status)}
            style={{
              backgroundColor: filter === status ? '#2563EB' : '#1E293B',
              color: '#FFFFFF',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.82rem',
              cursor: 'pointer',
              textTransform: 'capitalize',
            }}
          >
            {status}
          </button>
        ))}
        {canModerate && (
          <input
            aria-label="Moderation review note"
            placeholder="Review note..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{
              marginLeft: 'auto',
              minWidth: '220px',
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '6px 10px',
            }}
          />
        )}
      </div>

      {visible.length === 0 ? (
        <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '8px', color: '#94A3B8' }}>
          No moderation items in this view.
        </div>
      ) : (
        visible.map((item) => (
          <div
            key={item.id}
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
                [{item.severity.toUpperCase()}] {item.contentType} · {item.targetId}
              </div>
              <div style={{ color: '#CBD5E1', fontSize: '0.85rem', marginTop: '3px' }}>
                {item.reason}
              </div>
              <div style={{ color: '#94A3B8', fontSize: '0.76rem', marginTop: '4px' }}>
                Author: {item.authorId} · Reported by: {item.reportedBy} · Status: {item.status}
              </div>
            </div>

            {canModerate && item.status === 'pending' && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => onReviewItem(item.id, 'approved', note)}
                  style={{
                    backgroundColor: '#10B981',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onReviewItem(item.id, 'rejected', note)}
                  style={{
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Reject & Remove
                </button>
                <button
                  type="button"
                  onClick={() => onReviewItem(item.id, 'escalated', note)}
                  style={{
                    backgroundColor: '#F59E0B',
                    color: '#0F172A',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '6px 10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Escalate
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
};
