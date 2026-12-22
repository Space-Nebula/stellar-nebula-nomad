export type ForumCategory =
  | 'general'
  | 'strategy'
  | 'trading'
  | 'guilds'
  | 'guides'
  | 'announcements';

export type CommunityRole = 'player' | 'moderator' | 'admin' | 'super_admin';

export type SharedContentType = 'guide' | 'ship_build' | 'nebula_map' | 'fan_art';

export type ActivityType =
  | 'thread_created'
  | 'reply_posted'
  | 'event_scheduled'
  | 'event_rsvp'
  | 'content_shared'
  | 'player_followed';

export type ModerationTargetType = 'thread' | 'reply' | 'content' | 'event';

export interface ForumReplyView {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: number;
  upvoters: string[];
  hidden?: boolean;
}

export interface ForumThreadView {
  id: string;
  category: ForumCategory;
  title: string;
  body: string;
  authorId: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  locked: boolean;
  hidden?: boolean;
  views: number;
  upvoters: string[];
  replyCount: number;
}

export interface CommunityProfileView {
  userId: string;
  displayName: string;
  bio: string;
  guildTag?: string;
  badges: string[];
  reputation: number;
  threadsCreated: number;
  contentShared: number;
  followers: string[];
  following: string[];
  muted?: boolean;
}

export interface SocialActivityView {
  id: string;
  type: ActivityType;
  actorId: string;
  targetId: string;
  summary: string;
  createdAt: number;
}

export interface CommunityEventView {
  id: string;
  title: string;
  description: string;
  category: 'tournament' | 'expedition' | 'trading_fair' | 'guild_meetup' | 'ama';
  hostId: string;
  sector: string;
  startsAt: number;
  endsAt: number;
  maxParticipants: number;
  participants: string[];
  cancelled: boolean;
}

export interface SharedContentView {
  id: string;
  type: SharedContentType;
  title: string;
  summary: string;
  body: string;
  authorId: string;
  tags: string[];
  upvoters: string[];
  hidden?: boolean;
  createdAt: number;
}

export interface ContentFlagView {
  id: string;
  targetType: ModerationTargetType;
  targetId: string;
  reporterId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: number;
}

export interface UserMuteView {
  userId: string;
  mutedBy: string;
  reason: string;
  expiresAt: number;
}

export function canModerateCommunity(role: CommunityRole | string): boolean {
  return role === 'moderator' || role === 'admin' || role === 'super_admin';
}

export function getEventStatus(
  event: CommunityEventView,
  nowMs = Date.now(),
): 'cancelled' | 'upcoming' | 'live' | 'ended' {
  if (event.cancelled) return 'cancelled';
  if (nowMs < event.startsAt) return 'upcoming';
  if (nowMs <= event.endsAt) return 'live';
  return 'ended';
}

export function formatRelativeTimestamp(timestampMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
