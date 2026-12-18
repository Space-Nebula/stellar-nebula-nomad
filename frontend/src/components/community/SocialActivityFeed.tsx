import React, { useMemo, useState } from 'react';
import {
  ActivityType,
  SocialActivityView,
  formatRelativeTimestamp,
} from '../../utils/community';

export interface SocialActivityFeedProps {
  items: SocialActivityView[];
  followingIds: string[];
  currentUserId: string;
}

const ACTIVITY_LABELS: Record<ActivityType, string> = {
  thread_created: 'Discussion',
  reply_posted: 'Reply',
  event_scheduled: 'Event',
  event_rsvp: 'RSVP',
  content_shared: 'Content',
  player_followed: 'Social',
};

export const SocialActivityFeed: React.FC<SocialActivityFeedProps> = ({
  items,
  followingIds,
  currentUserId,
}) => {
  const [scope, setScope] = useState<'all' | 'following'>('all');
  const [filterType, setFilterType] = useState<ActivityType | 'all'>('all');

  const visible = useMemo(() => {
    const allowed = new Set([...followingIds, currentUserId]);
    return items
      .filter((item) => (scope === 'following' ? allowed.has(item.actorId) : true))
      .filter((item) => (filterType === 'all' ? true : item.type === filterType));
  }, [items, followingIds, currentUserId, scope, filterType]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setScope('all')}
          style={{
            backgroundColor: scope === 'all' ? '#2563EB' : '#1E293B',
            color: '#FFFFFF',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '6px 12px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          Global Feed
        </button>
        <button
          type="button"
          onClick={() => setScope('following')}
          style={{
            backgroundColor: scope === 'following' ? '#2563EB' : '#1E293B',
            color: '#FFFFFF',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '6px 12px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          Following Only
        </button>
        <select
          aria-label="Filter activity type"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value as ActivityType | 'all')}
          style={{
            marginLeft: 'auto',
            backgroundColor: '#0F172A',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '6px 10px',
          }}
        >
          <option value="all">All Activity</option>
          <option value="thread_created">Discussions</option>
          <option value="reply_posted">Replies</option>
          <option value="event_scheduled">Events Scheduled</option>
          <option value="event_rsvp">Event RSVPs</option>
          <option value="content_shared">Shared Content</option>
          <option value="player_followed">Follows</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <div style={{ backgroundColor: '#1E293B', padding: '16px', borderRadius: '8px', color: '#94A3B8' }}>
          No social activity yet for this view.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {visible.map((item) => (
            <div
              key={item.id}
              style={{
                backgroundColor: '#1E293B',
                border: '1px solid #334155',
                borderRadius: '8px',
                padding: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div>
                <span
                  style={{
                    backgroundColor: '#0F172A',
                    color: '#38BDF8',
                    borderRadius: '4px',
                    padding: '2px 6px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    marginRight: '8px',
                  }}
                >
                  {ACTIVITY_LABELS[item.type]}
                </span>
                <strong style={{ color: '#F8FAFC' }}>{item.actorId}</strong>{' '}
                <span style={{ color: '#CBD5E1' }}>{item.summary}</span>
              </div>
              <span style={{ color: '#64748B', fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                {formatRelativeTimestamp(item.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
