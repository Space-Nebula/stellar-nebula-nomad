import React, { useState } from 'react';
import {
  CommunityEventView,
  CommunityProfileView,
  CommunityRole,
  ContentFlagView,
  ForumReplyView,
  ForumThreadView,
  SharedContentView,
  SocialActivityView,
  UserMuteView,
  canModerateCommunity,
} from '../utils/community';
import { DiscussionForum } from '../components/community/DiscussionForum';
import { PlayerProfileCard } from '../components/community/PlayerProfileCard';
import { SocialActivityFeed } from '../components/community/SocialActivityFeed';
import { CommunityEventsPanel } from '../components/community/CommunityEventsPanel';
import { ContentSharingGallery } from '../components/community/ContentSharingGallery';
import { ModerationPanel } from '../components/community/ModerationPanel';

export type CommunityTab = 'discussions' | 'feed' | 'events' | 'content' | 'profiles' | 'moderation';

export interface CommunityHubProps {
  currentUserId?: string;
  userRole?: CommunityRole;
  initialTab?: CommunityTab;
  initialThreads?: ForumThreadView[];
  initialEvents?: CommunityEventView[];
  initialContent?: SharedContentView[];
  initialProfiles?: CommunityProfileView[];
  initialFlags?: ContentFlagView[];
}

const DEFAULT_NOW = Date.now();

const SEED_THREADS: ForumThreadView[] = [
  {
    id: 'thr-1',
    category: 'strategy',
    title: 'Best scanner loadouts for Tier-4 Dark Matter sectors',
    body: 'Share your favorite ship upgrade combos for maximizing essence per fuel burned.',
    authorId: 'commander-nova',
    tags: ['scanning', 'dark-matter'],
    createdAt: DEFAULT_NOW - 7_200_000,
    updatedAt: DEFAULT_NOW - 3_600_000,
    pinned: true,
    locked: false,
    hidden: false,
    views: 128,
    upvoters: ['pilot-vega'],
    replyCount: 1,
  },
];

const SEED_REPLIES: Record<string, ForumReplyView[]> = {
  'thr-1': [
    {
      id: 'rep-1',
      threadId: 'thr-1',
      authorId: 'pilot-vega',
      body: 'Quantum Array L3 + Fuel Thrusters gives the best essence-to-fuel efficiency.',
      createdAt: DEFAULT_NOW - 3_600_000,
      upvoters: ['commander-nova'],
    },
  ],
};

const SEED_EVENTS: CommunityEventView[] = [
  {
    id: 'evt-1',
    title: 'Orion Rim Expedition Rally',
    description: 'Coordinated guild survey with bonus discovery bounties.',
    category: 'expedition',
    hostId: 'commander-nova',
    sector: 'Sector 7-G',
    startsAt: DEFAULT_NOW + 86_400_000,
    endsAt: DEFAULT_NOW + 93_600_000,
    maxParticipants: 50,
    participants: ['commander-nova', 'pilot-vega'],
    cancelled: false,
  },
];

const SEED_CONTENT: SharedContentView[] = [
  {
    id: 'cnt-1',
    type: 'guide',
    title: 'Zero-to-Fleet Beginner Trade Route Guide',
    summary: 'Fuel and ore trade loop for new nomads.',
    body: 'Start in inner sectors, sell excess fuel, and upgrade cargo holds before jumping to deep nebulae.',
    authorId: 'commander-nova',
    tags: ['beginner', 'trading'],
    upvoters: ['pilot-vega'],
    createdAt: DEFAULT_NOW - 10_800_000,
  },
];

const SEED_PROFILES: CommunityProfileView[] = [
  {
    userId: 'commander-nova',
    displayName: 'Commander Nova',
    bio: 'Deep-sector nebula cartographer and fleet strategist.',
    guildTag: 'ORION',
    badges: ['Pioneer', 'Cartographer'],
    reputation: 420,
    threadsCreated: 1,
    contentShared: 1,
    followers: ['pilot-vega'],
    following: ['pilot-vega'],
  },
  {
    userId: 'pilot-vega',
    displayName: 'Pilot Vega',
    bio: 'Resource trader & guild tournament host.',
    guildTag: 'VEGA',
    badges: ['Trader', 'Mentor'],
    reputation: 310,
    threadsCreated: 0,
    contentShared: 0,
    followers: ['commander-nova'],
    following: ['commander-nova'],
  },
];

export const CommunityHub: React.FC<CommunityHubProps> = ({
  currentUserId = 'commander-nova',
  userRole = 'player',
  initialTab = 'discussions',
  initialThreads = SEED_THREADS,
  initialEvents = SEED_EVENTS,
  initialContent = SEED_CONTENT,
  initialProfiles = SEED_PROFILES,
  initialFlags = [],
}) => {
  const [activeTab, setActiveTab] = useState<CommunityTab>(initialTab);
  const [threads, setThreads] = useState<ForumThreadView[]>(initialThreads);
  const [repliesByThread, setRepliesByThread] =
    useState<Record<string, ForumReplyView[]>>(SEED_REPLIES);
  const [events, setEvents] = useState<CommunityEventView[]>(initialEvents);
  const [contentItems, setContentItems] = useState<SharedContentView[]>(initialContent);
  const [profiles, setProfiles] = useState<CommunityProfileView[]>(initialProfiles);
  const [flags, setFlags] = useState<ContentFlagView[]>(initialFlags);
  const [mutes, setMutes] = useState<UserMuteView[]>([]);
  const [activities, setActivities] = useState<SocialActivityView[]>([
    {
      id: 'act-1',
      type: 'thread_created',
      actorId: 'commander-nova',
      targetId: 'thr-1',
      summary: 'Started discussion "Best scanner loadouts for Tier-4 Dark Matter sectors"',
      createdAt: DEFAULT_NOW - 7_200_000,
    },
  ]);

  const isMod = canModerateCommunity(userRole);
  const isCurrentUserMuted = mutes.some(
    (m) => m.userId === currentUserId && m.expiresAt > Date.now(),
  );
  const currentProfile = profiles.find((p) => p.userId === currentUserId);

  const pushActivity = (
    type: SocialActivityView['type'],
    targetId: string,
    summary: string,
  ) => {
    setActivities((prev) => [
      {
        id: `act-${Date.now()}-${prev.length + 1}`,
        type,
        actorId: currentUserId,
        targetId,
        summary,
        createdAt: Date.now(),
      },
      ...prev,
    ]);
  };

  const tabs: Array<{ id: CommunityTab; label: string }> = [
    { id: 'discussions', label: `Discussions (${threads.filter((t) => !t.hidden).length})` },
    { id: 'feed', label: 'Activity Feed' },
    { id: 'events', label: `Events (${events.length})` },
    { id: 'content', label: `Shared Content (${contentItems.filter((c) => !c.hidden).length})` },
    { id: 'profiles', label: 'Profiles' },
    ...(isMod
      ? [
          {
            id: 'moderation' as const,
            label: `Moderation (${flags.filter((f) => f.status === 'open').length})`,
          },
        ]
      : []),
  ];

  return (
    <div
      style={{
        maxWidth: '1200px',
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
          marginBottom: '20px',
          borderBottom: '1px solid #334155',
          paddingBottom: '14px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.65rem', fontWeight: 800 }}>
            Stellar Community Hub
          </h1>
          <p style={{ margin: '4px 0 0 0', color: '#94A3B8', fontSize: '0.88rem' }}>
            Discussions, player profiles, events, shared guides, and community moderation
          </p>
        </div>
        <div style={{ fontSize: '0.82rem', color: '#94A3B8' }}>
          Signed in as <strong style={{ color: '#38BDF8' }}>{currentUserId}</strong> ({userRole})
        </div>
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Community sections"
        style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px' }}
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              style={{
                backgroundColor: active ? '#2563EB' : '#1E293B',
                color: active ? '#FFFFFF' : '#CBD5E1',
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

      {activeTab === 'discussions' && (
        <DiscussionForum
          threads={threads}
          repliesByThread={repliesByThread}
          currentUserId={currentUserId}
          userRole={userRole}
          isMuted={isCurrentUserMuted}
          onCreateThread={(input) => {
            const id = `thr-${Date.now()}`;
            const now = Date.now();
            const created: ForumThreadView = {
              id,
              category: input.category,
              title: input.title,
              body: input.body,
              authorId: currentUserId,
              tags: input.tags,
              createdAt: now,
              updatedAt: now,
              pinned: false,
              locked: false,
              hidden: false,
              views: 0,
              upvoters: [],
              replyCount: 0,
            };
            setThreads((prev) => [created, ...prev]);
            pushActivity('thread_created', id, `Started discussion "${input.title}"`);
          }}
          onAddReply={(threadId, body) => {
            const reply: ForumReplyView = {
              id: `rep-${Date.now()}`,
              threadId,
              authorId: currentUserId,
              body,
              createdAt: Date.now(),
              upvoters: [],
            };
            setRepliesByThread((prev) => ({
              ...prev,
              [threadId]: [...(prev[threadId] ?? []), reply],
            }));
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? { ...t, replyCount: t.replyCount + 1, updatedAt: Date.now() }
                  : t,
              ),
            );
            pushActivity('reply_posted', threadId, `Replied to thread ${threadId}`);
          }}
          onToggleUpvote={(threadId) => {
            setThreads((prev) =>
              prev.map((t) => {
                if (t.id !== threadId) return t;
                const has = t.upvoters.includes(currentUserId);
                return {
                  ...t,
                  upvoters: has
                    ? t.upvoters.filter((u) => u !== currentUserId)
                    : [...t.upvoters, currentUserId],
                };
              }),
            );
          }}
          onFlagThread={(threadId, reason) => {
            setFlags((prev) => [
              {
                id: `flg-${Date.now()}`,
                targetType: 'thread',
                targetId: threadId,
                reporterId: currentUserId,
                reason,
                status: 'open',
                createdAt: Date.now(),
              },
              ...prev,
            ]);
          }}
          onHideThread={(threadId, hidden) => {
            setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, hidden } : t)));
          }}
          onLockThread={(threadId, locked) => {
            setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, locked } : t)));
          }}
        />
      )}

      {activeTab === 'feed' && (
        <SocialActivityFeed
          items={activities}
          followingIds={currentProfile?.following ?? []}
          currentUserId={currentUserId}
        />
      )}

      {activeTab === 'events' && (
        <CommunityEventsPanel
          events={events}
          currentUserId={currentUserId}
          isMuted={isCurrentUserMuted}
          onCreateEvent={(input) => {
            const id = `evt-${Date.now()}`;
            setEvents((prev) => [
              {
                id,
                ...input,
                hostId: currentUserId,
                participants: [currentUserId],
                cancelled: false,
              },
              ...prev,
            ]);
            pushActivity('event_scheduled', id, `Scheduled event "${input.title}"`);
          }}
          onToggleRsvp={(eventId, attending) => {
            setEvents((prev) =>
              prev.map((e) => {
                if (e.id !== eventId) return e;
                const participants = attending
                  ? e.participants.includes(currentUserId)
                    ? e.participants
                    : [...e.participants, currentUserId]
                  : e.participants.filter((u) => u !== currentUserId);
                return { ...e, participants };
              }),
            );
            if (attending) {
              pushActivity('event_rsvp', eventId, `RSVP'd to event ${eventId}`);
            }
          }}
        />
      )}

      {activeTab === 'content' && (
        <ContentSharingGallery
          items={contentItems}
          currentUserId={currentUserId}
          isMuted={isCurrentUserMuted}
          onShareContent={(input) => {
            const id = `cnt-${Date.now()}`;
            setContentItems((prev) => [
              {
                id,
                ...input,
                authorId: currentUserId,
                upvoters: [],
                createdAt: Date.now(),
              },
              ...prev,
            ]);
            pushActivity('content_shared', id, `Published "${input.title}"`);
          }}
          onUpvoteContent={(contentId) => {
            setContentItems((prev) =>
              prev.map((c) => {
                if (c.id !== contentId) return c;
                const has = c.upvoters.includes(currentUserId);
                return {
                  ...c,
                  upvoters: has
                    ? c.upvoters.filter((u) => u !== currentUserId)
                    : [...c.upvoters, currentUserId],
                };
              }),
            );
          }}
          onFlagContent={(contentId, reason) => {
            setFlags((prev) => [
              {
                id: `flg-${Date.now()}`,
                targetType: 'content',
                targetId: contentId,
                reporterId: currentUserId,
                reason,
                status: 'open',
                createdAt: Date.now(),
              },
              ...prev,
            ]);
          }}
        />
      )}

      {activeTab === 'profiles' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '16px',
          }}
        >
          {profiles.map((profile) => (
            <PlayerProfileCard
              key={profile.userId}
              profile={{
                ...profile,
                muted: mutes.some((m) => m.userId === profile.userId && m.expiresAt > Date.now()),
              }}
              currentUserId={currentUserId}
              onToggleFollow={(targetId) => {
                setProfiles((prev) =>
                  prev.map((p) => {
                    if (p.userId === targetId) {
                      const has = p.followers.includes(currentUserId);
                      return {
                        ...p,
                        followers: has
                          ? p.followers.filter((u) => u !== currentUserId)
                          : [...p.followers, currentUserId],
                      };
                    }
                    if (p.userId === currentUserId) {
                      const has = p.following.includes(targetId);
                      return {
                        ...p,
                        following: has
                          ? p.following.filter((u) => u !== targetId)
                          : [...p.following, targetId],
                      };
                    }
                    return p;
                  }),
                );
              }}
              onUpdateBio={(bio) => {
                setProfiles((prev) =>
                  prev.map((p) => (p.userId === currentUserId ? { ...p, bio } : p)),
                );
              }}
            />
          ))}
        </div>
      )}

      {activeTab === 'moderation' && (
        <ModerationPanel
          userRole={userRole}
          flags={flags}
          mutes={mutes}
          onResolveFlag={(flagId, decision, hideTarget) => {
            const target = flags.find((f) => f.id === flagId);
            setFlags((prev) =>
              prev.map((f) => (f.id === flagId ? { ...f, status: decision } : f)),
            );
            if (target && hideTarget) {
              if (target.targetType === 'thread') {
                setThreads((prev) =>
                  prev.map((t) => (t.id === target.targetId ? { ...t, hidden: true } : t)),
                );
              } else if (target.targetType === 'content') {
                setContentItems((prev) =>
                  prev.map((c) => (c.id === target.targetId ? { ...c, hidden: true } : c)),
                );
              }
            }
          }}
          onMuteUser={(userId, durationMinutes, reason) => {
            setMutes((prev) => [
              {
                userId,
                mutedBy: currentUserId,
                reason,
                expiresAt: Date.now() + durationMinutes * 60_000,
              },
              ...prev.filter((m) => m.userId !== userId),
            ]);
          }}
          onUnmuteUser={(userId) => {
            setMutes((prev) => prev.filter((m) => m.userId !== userId));
          }}
        />
      )}
    </div>
  );
};
