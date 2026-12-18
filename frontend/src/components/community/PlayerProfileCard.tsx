import React, { useState } from 'react';
import { CommunityProfileView } from '../../utils/community';

export interface PlayerProfileCardProps {
  profile: CommunityProfileView;
  currentUserId: string;
  onToggleFollow: (targetUserId: string) => void;
  onUpdateBio?: (bio: string) => void;
}

export const PlayerProfileCard: React.FC<PlayerProfileCardProps> = ({
  profile,
  currentUserId,
  onToggleFollow,
  onUpdateBio,
}) => {
  const isSelf = profile.userId === currentUserId;
  const isFollowing = profile.followers.includes(currentUserId);
  const [editing, setEditing] = useState(false);
  const [bioDraft, setBioDraft] = useState(profile.bio);

  return (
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#F8FAFC' }}>
            {profile.displayName}{' '}
            {profile.guildTag && (
              <span style={{ color: '#38BDF8', fontSize: '0.8rem' }}>[{profile.guildTag}]</span>
            )}
          </div>
          <div style={{ color: '#94A3B8', fontSize: '0.78rem' }}>@{profile.userId}</div>
        </div>
        {!isSelf ? (
          <button
            type="button"
            onClick={() => onToggleFollow(profile.userId)}
            style={{
              backgroundColor: isFollowing ? '#334155' : '#2563EB',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '6px 12px',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>
        ) : (
          onUpdateBio && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              style={{
                backgroundColor: '#0F172A',
                color: '#38BDF8',
                border: '1px solid #334155',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              {editing ? 'Cancel' : 'Edit Bio'}
            </button>
          )
        )}
      </div>

      {profile.muted && (
        <span style={{ color: '#F87171', fontSize: '0.78rem', fontWeight: 600 }}>
          Currently Muted
        </span>
      )}

      {editing && onUpdateBio ? (
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            aria-label="Edit bio"
            value={bioDraft}
            onChange={(e) => setBioDraft(e.target.value)}
            style={{
              flex: 1,
              backgroundColor: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '6px',
              padding: '6px 8px',
            }}
          />
          <button
            type="button"
            onClick={() => {
              onUpdateBio(bioDraft);
              setEditing(false);
            }}
            style={{
              backgroundColor: '#10B981',
              color: '#0F172A',
              border: 'none',
              borderRadius: '6px',
              padding: '6px 12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Save
          </button>
        </div>
      ) : (
        <p style={{ margin: 0, color: '#CBD5E1', fontSize: '0.86rem' }}>
          {profile.bio || 'No bio added yet.'}
        </p>
      )}

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {profile.badges.map((badge) => (
          <span
            key={badge}
            style={{
              backgroundColor: '#0F172A',
              color: '#A855F7',
              border: '1px solid #334155',
              borderRadius: '9999px',
              padding: '2px 8px',
              fontSize: '0.72rem',
              fontWeight: 600,
            }}
          >
            {badge}
          </span>
        ))}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '8px',
          backgroundColor: '#0F172A',
          padding: '10px',
          borderRadius: '8px',
          textAlign: 'center',
          fontSize: '0.78rem',
        }}
      >
        <div>
          <div style={{ color: '#94A3B8' }}>Rep</div>
          <div style={{ color: '#10B981', fontWeight: 700 }}>{profile.reputation}</div>
        </div>
        <div>
          <div style={{ color: '#94A3B8' }}>Followers</div>
          <div style={{ color: '#F8FAFC', fontWeight: 700 }}>{profile.followers.length}</div>
        </div>
        <div>
          <div style={{ color: '#94A3B8' }}>Following</div>
          <div style={{ color: '#F8FAFC', fontWeight: 700 }}>{profile.following.length}</div>
        </div>
        <div>
          <div style={{ color: '#94A3B8' }}>Posts</div>
          <div style={{ color: '#38BDF8', fontWeight: 700 }}>
            {profile.threadsCreated + profile.contentShared}
          </div>
        </div>
      </div>
    </div>
  );
};
