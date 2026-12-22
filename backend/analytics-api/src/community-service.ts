export type ForumCategory =
  | 'general'
  | 'strategy'
  | 'trading'
  | 'guilds'
  | 'guides'
  | 'announcements';

export type CommunityRole = 'player' | 'moderator' | 'admin' | 'super_admin';

export type ModerationTargetType = 'thread' | 'reply' | 'content' | 'event';

export type SharedContentType = 'guide' | 'ship_build' | 'nebula_map' | 'fan_art';

export type ActivityType =
  | 'thread_created'
  | 'reply_posted'
  | 'event_scheduled'
  | 'event_rsvp'
  | 'content_shared'
  | 'player_followed';

export interface ForumReply {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: number;
  upvoters: string[];
  hidden: boolean;
  hiddenReason?: string;
}

export interface ForumThread {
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
  hidden: boolean;
  hiddenReason?: string;
  views: number;
  upvoters: string[];
  replyCount: number;
}

export interface CommunityProfile {
  userId: string;
  displayName: string;
  bio: string;
  guildTag?: string;
  avatarSeed: string;
  badges: string[];
  reputation: number;
  threadsCreated: number;
  contentShared: number;
  followers: string[];
  following: string[];
  joinedAt: number;
}

export interface SocialActivityItem {
  id: string;
  type: ActivityType;
  actorId: string;
  targetId: string;
  summary: string;
  createdAt: number;
}

export interface CommunityEvent {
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
  hidden: boolean;
  createdAt: number;
}

export interface SharedContentItem {
  id: string;
  type: SharedContentType;
  title: string;
  summary: string;
  body: string;
  authorId: string;
  tags: string[];
  upvoters: string[];
  bookmarkers: string[];
  hidden: boolean;
  hiddenReason?: string;
  createdAt: number;
}

export interface ContentFlag {
  id: string;
  targetType: ModerationTargetType;
  targetId: string;
  reporterId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: number;
  resolvedBy?: string;
  resolvedAt?: number;
  resolutionNote?: string;
}

export interface UserMuteRecord {
  userId: string;
  mutedBy: string;
  reason: string;
  mutedAt: number;
  expiresAt: number;
}

export interface ModerationLogEntry {
  id: string;
  action: 'hide' | 'unhide' | 'lock' | 'unlock' | 'pin' | 'unpin' | 'mute' | 'unmute' | 'flag_resolved' | 'flag_dismissed';
  actorId: string;
  targetType: ModerationTargetType | 'user' | 'flag';
  targetId: string;
  reason: string;
  timestamp: number;
}

export class CommunityServiceError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CommunityServiceError';
    this.statusCode = statusCode;
  }
}

export function isModeratorRole(role: string): boolean {
  return role === 'moderator' || role === 'admin' || role === 'super_admin';
}

export class CommunityService {
  private threads = new Map<string, ForumThread>();
  private replies = new Map<string, ForumReply[]>();
  private profiles = new Map<string, CommunityProfile>();
  private activities: SocialActivityItem[] = [];
  private events = new Map<string, CommunityEvent>();
  private sharedContent = new Map<string, SharedContentItem>();
  private flags = new Map<string, ContentFlag>();
  private mutes = new Map<string, UserMuteRecord>();
  private moderationLog: ModerationLogEntry[] = [];
  private seq = 1;

  constructor() {
    this.seedDefaults();
  }

  private nextId(prefix: string): string {
    const id = `${prefix}-${this.seq}`;
    this.seq += 1;
    return id;
  }

  private seedDefaults(): void {
    const now = Date.now();
    this.profiles.set('commander-nova', {
      userId: 'commander-nova',
      displayName: 'Commander Nova',
      bio: 'Deep-sector nebula cartographer and Stellar fleet strategist.',
      guildTag: 'ORION',
      avatarSeed: 'nova-01',
      badges: ['Pioneer', 'Cartographer'],
      reputation: 420,
      threadsCreated: 1,
      contentShared: 1,
      followers: ['pilot-vega'],
      following: ['pilot-vega'],
      joinedAt: now - 86_400_000 * 30,
    });

    this.profiles.set('pilot-vega', {
      userId: 'pilot-vega',
      displayName: 'Pilot Vega',
      bio: 'Resource arbitrage specialist & guild tournament organizer.',
      guildTag: 'VEGA',
      avatarSeed: 'vega-09',
      badges: ['Trader', 'Mentor'],
      reputation: 310,
      threadsCreated: 0,
      contentShared: 0,
      followers: ['commander-nova'],
      following: ['commander-nova'],
      joinedAt: now - 86_400_000 * 14,
    });

    const welcomeThread: ForumThread = {
      id: this.nextId('thr'),
      category: 'strategy',
      title: 'Best scanner loadouts for Tier-4 Dark Matter sectors',
      body: 'Share your favorite ship upgrade combos for maximizing essence per fuel burned.',
      authorId: 'commander-nova',
      tags: ['scanning', 'dark-matter', 'loadouts'],
      createdAt: now - 3_600_000 * 5,
      updatedAt: now - 3_600_000 * 2,
      pinned: true,
      locked: false,
      hidden: false,
      views: 128,
      upvoters: ['pilot-vega'],
      replyCount: 1,
    };
    this.threads.set(welcomeThread.id, welcomeThread);
    this.replies.set(welcomeThread.id, [
      {
        id: this.nextId('rep'),
        threadId: welcomeThread.id,
        authorId: 'pilot-vega',
        body: 'Pairing a Level 3 Quantum Array with fuel-efficiency thrusters cuts scan cost by 18%.',
        createdAt: now - 3_600_000 * 2,
        upvoters: ['commander-nova'],
        hidden: false,
      },
    ]);

    const kickoffEvent: CommunityEvent = {
      id: this.nextId('evt'),
      title: 'Orion Rim Expedition Rally',
      description: 'Coordinated guild nebula survey with bonus discovery bounties.',
      category: 'expedition',
      hostId: 'commander-nova',
      sector: 'Sector 7-G (Orion Rim)',
      startsAt: now + 86_400_000,
      endsAt: now + 86_400_000 + 7_200_000,
      maxParticipants: 50,
      participants: ['commander-nova', 'pilot-vega'],
      cancelled: false,
      hidden: false,
      createdAt: now - 7_200_000,
    };
    this.events.set(kickoffEvent.id, kickoffEvent);

    const starterGuide: SharedContentItem = {
      id: this.nextId('cnt'),
      type: 'guide',
      title: 'Zero-to-Fleet Beginner Trade Route Guide',
      summary: 'Step-by-step fuel and ore loop for new Stellar Nebula Nomad pilots.',
      body: 'Start in inner low-volatility sectors, collect fuel surpluses, and swap into crystals during peak guild crafting hours.',
      authorId: 'commander-nova',
      tags: ['beginner', 'trading', 'guide'],
      upvoters: ['pilot-vega'],
      bookmarkers: ['pilot-vega'],
      hidden: false,
      createdAt: now - 10_800_000,
    };
    this.sharedContent.set(starterGuide.id, starterGuide);

    this.activities.push({
      id: this.nextId('act'),
      type: 'thread_created',
      actorId: 'commander-nova',
      targetId: welcomeThread.id,
      summary: `Started discussion "${welcomeThread.title}"`,
      createdAt: welcomeThread.createdAt,
    });
  }

  private ensureProfile(userId: string): CommunityProfile {
    const existing = this.profiles.get(userId);
    if (existing) return existing;
    const created: CommunityProfile = {
      userId,
      displayName: userId,
      bio: '',
      avatarSeed: userId,
      badges: ['Nomad'],
      reputation: 0,
      threadsCreated: 0,
      contentShared: 0,
      followers: [],
      following: [],
      joinedAt: Date.now(),
    };
    this.profiles.set(userId, created);
    return created;
  }

  private assertNotMuted(userId: string): void {
    const record = this.mutes.get(userId);
    if (!record) return;
    if (Date.now() >= record.expiresAt) {
      this.mutes.delete(userId);
      return;
    }
    throw new CommunityServiceError(
      `User ${userId} is muted until ${new Date(record.expiresAt).toISOString()}: ${record.reason}`,
      403,
    );
  }

  private assertModerator(role: string): void {
    if (!isModeratorRole(role)) {
      throw new CommunityServiceError('Moderator or admin role required', 403);
    }
  }

  private pushActivity(
    type: ActivityType,
    actorId: string,
    targetId: string,
    summary: string,
  ): void {
    this.activities.unshift({
      id: this.nextId('act'),
      type,
      actorId,
      targetId,
      summary,
      createdAt: Date.now(),
    });
    if (this.activities.length > 500) {
      this.activities.pop();
    }
  }

  private pushModerationLog(
    action: ModerationLogEntry['action'],
    actorId: string,
    targetType: ModerationLogEntry['targetType'],
    targetId: string,
    reason: string,
  ): ModerationLogEntry {
    const entry: ModerationLogEntry = {
      id: this.nextId('mod'),
      action,
      actorId,
      targetType,
      targetId,
      reason,
      timestamp: Date.now(),
    };
    this.moderationLog.unshift(entry);
    return entry;
  }

  // ── Discussion Forums & Threads ──────────────────────────────────────────

  public listThreads(filters?: {
    category?: ForumCategory;
    search?: string;
    includeHidden?: boolean;
  }): ForumThread[] {
    const search = filters?.search?.trim().toLowerCase();
    return Array.from(this.threads.values())
      .filter((t) => (filters?.includeHidden ? true : !t.hidden))
      .filter((t) => (filters?.category ? t.category === filters.category : true))
      .filter((t) =>
        search
          ? t.title.toLowerCase().includes(search) ||
            t.body.toLowerCase().includes(search) ||
            t.tags.some((tag) => tag.toLowerCase().includes(search))
          : true,
      )
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }

  public getThreadDetail(
    threadId: string,
    includeHidden = false,
  ): { thread: ForumThread; replies: ForumReply[] } {
    const thread = this.threads.get(threadId);
    if (!thread || (thread.hidden && !includeHidden)) {
      throw new CommunityServiceError('Thread not found', 404);
    }
    thread.views += 1;
    const threadReplies = (this.replies.get(threadId) ?? []).filter((r) =>
      includeHidden ? true : !r.hidden,
    );
    return { thread, replies: threadReplies };
  }

  public createThread(input: {
    authorId: string;
    category: ForumCategory;
    title: string;
    body: string;
    tags?: string[];
  }): ForumThread {
    this.assertNotMuted(input.authorId);
    const title = input.title.trim();
    const body = input.body.trim();
    if (title.length < 3 || body.length < 3) {
      throw new CommunityServiceError('Thread title and body must be at least 3 characters', 400);
    }

    const profile = this.ensureProfile(input.authorId);
    const now = Date.now();
    const thread: ForumThread = {
      id: this.nextId('thr'),
      category: input.category,
      title,
      body,
      authorId: input.authorId,
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8),
      createdAt: now,
      updatedAt: now,
      pinned: false,
      locked: false,
      hidden: false,
      views: 0,
      upvoters: [],
      replyCount: 0,
    };

    this.threads.set(thread.id, thread);
    this.replies.set(thread.id, []);
    profile.threadsCreated += 1;
    profile.reputation += 5;

    this.pushActivity(
      'thread_created',
      input.authorId,
      thread.id,
      `Started discussion "${thread.title}"`,
    );
    return thread;
  }

  public addReply(input: {
    threadId: string;
    authorId: string;
    body: string;
  }): ForumReply {
    this.assertNotMuted(input.authorId);
    const thread = this.threads.get(input.threadId);
    if (!thread || thread.hidden) {
      throw new CommunityServiceError('Thread not found', 404);
    }
    if (thread.locked) {
      throw new CommunityServiceError('Thread is locked for new replies', 403);
    }
    const body = input.body.trim();
    if (body.length < 2) {
      throw new CommunityServiceError('Reply body is too short', 400);
    }

    const profile = this.ensureProfile(input.authorId);
    const reply: ForumReply = {
      id: this.nextId('rep'),
      threadId: input.threadId,
      authorId: input.authorId,
      body,
      createdAt: Date.now(),
      upvoters: [],
      hidden: false,
    };
    const list = this.replies.get(input.threadId) ?? [];
    list.push(reply);
    this.replies.set(input.threadId, list);
    thread.replyCount = list.filter((r) => !r.hidden).length;
    thread.updatedAt = reply.createdAt;
    profile.reputation += 2;

    this.pushActivity(
      'reply_posted',
      input.authorId,
      thread.id,
      `Replied in "${thread.title}"`,
    );
    return reply;
  }

  public toggleThreadUpvote(threadId: string, userId: string): ForumThread {
    const thread = this.threads.get(threadId);
    if (!thread || thread.hidden) {
      throw new CommunityServiceError('Thread not found', 404);
    }
    const idx = thread.upvoters.indexOf(userId);
    if (idx >= 0) {
      thread.upvoters.splice(idx, 1);
    } else {
      thread.upvoters.push(userId);
      const author = this.ensureProfile(thread.authorId);
      author.reputation += 1;
    }
    return thread;
  }

  // ── Player Profiles & Social Graph ───────────────────────────────────────

  public listProfiles(): CommunityProfile[] {
    return Array.from(this.profiles.values()).sort((a, b) => b.reputation - a.reputation);
  }

  public getProfile(userId: string): CommunityProfile {
    return this.ensureProfile(userId);
  }

  public updateProfile(
    userId: string,
    patch: { displayName?: string; bio?: string; guildTag?: string },
  ): CommunityProfile {
    const profile = this.ensureProfile(userId);
    if (typeof patch.displayName === 'string' && patch.displayName.trim().length >= 2) {
      profile.displayName = patch.displayName.trim().slice(0, 48);
    }
    if (typeof patch.bio === 'string') {
      profile.bio = patch.bio.trim().slice(0, 280);
    }
    if (typeof patch.guildTag === 'string') {
      profile.guildTag = patch.guildTag.trim().toUpperCase().slice(0, 8) || undefined;
    }
    return profile;
  }

  public toggleFollow(
    followerId: string,
    targetId: string,
  ): { following: boolean; followerCount: number } {
    if (followerId === targetId) {
      throw new CommunityServiceError('Cannot follow yourself', 400);
    }
    const follower = this.ensureProfile(followerId);
    const target = this.ensureProfile(targetId);

    const existingIdx = follower.following.indexOf(targetId);
    if (existingIdx >= 0) {
      follower.following.splice(existingIdx, 1);
      target.followers = target.followers.filter((id) => id !== followerId);
      return { following: false, followerCount: target.followers.length };
    }

    follower.following.push(targetId);
    if (!target.followers.includes(followerId)) {
      target.followers.push(followerId);
    }
    this.pushActivity(
      'player_followed',
      followerId,
      targetId,
      `${follower.displayName} followed ${target.displayName}`,
    );
    return { following: true, followerCount: target.followers.length };
  }

  // ── Social Activity Feed ─────────────────────────────────────────────────

  public getActivityFeed(options?: {
    userId?: string;
    followingOnly?: boolean;
    type?: ActivityType;
    limit?: number;
  }): SocialActivityItem[] {
    let items = this.activities;
    if (options?.followingOnly && options.userId) {
      const profile = this.ensureProfile(options.userId);
      const allowed = new Set([...profile.following, options.userId]);
      items = items.filter((item) => allowed.has(item.actorId));
    }
    if (options?.type) {
      items = items.filter((item) => item.type === options.type);
    }
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50));
    return items.slice(0, limit);
  }

  // ── Schedulable Community Events ─────────────────────────────────────────

  public listEvents(includeHidden = false): CommunityEvent[] {
    return Array.from(this.events.values())
      .filter((e) => (includeHidden ? true : !e.hidden))
      .sort((a, b) => a.startsAt - b.startsAt);
  }

  public createEvent(input: {
    hostId: string;
    title: string;
    description: string;
    category: CommunityEvent['category'];
    sector: string;
    startsAt: number;
    endsAt: number;
    maxParticipants: number;
  }): CommunityEvent {
    this.assertNotMuted(input.hostId);
    if (input.title.trim().length < 3) {
      throw new CommunityServiceError('Event title must be at least 3 characters', 400);
    }
    if (input.endsAt <= input.startsAt) {
      throw new CommunityServiceError('Event end time must be after start time', 400);
    }
    if (input.maxParticipants < 2 || input.maxParticipants > 10_000) {
      throw new CommunityServiceError('maxParticipants must be between 2 and 10000', 400);
    }

    this.ensureProfile(input.hostId);
    const event: CommunityEvent = {
      id: this.nextId('evt'),
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      hostId: input.hostId,
      sector: input.sector.trim() || 'Central Hub',
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxParticipants: input.maxParticipants,
      participants: [input.hostId],
      cancelled: false,
      hidden: false,
      createdAt: Date.now(),
    };
    this.events.set(event.id, event);
    this.pushActivity(
      'event_scheduled',
      input.hostId,
      event.id,
      `Scheduled community event "${event.title}"`,
    );
    return event;
  }

  public rsvpEvent(eventId: string, userId: string): CommunityEvent {
    const event = this.events.get(eventId);
    if (!event || event.hidden) {
      throw new CommunityServiceError('Event not found', 404);
    }
    if (event.cancelled) {
      throw new CommunityServiceError('Event has been cancelled', 400);
    }
    if (event.participants.includes(userId)) {
      return event;
    }
    if (event.participants.length >= event.maxParticipants) {
      throw new CommunityServiceError('Event has reached maximum participant capacity', 409);
    }
    this.ensureProfile(userId);
    event.participants.push(userId);
    this.pushActivity('event_rsvp', userId, event.id, `RSVP'd to "${event.title}"`);
    return event;
  }

  public cancelRsvp(eventId: string, userId: string): CommunityEvent {
    const event = this.events.get(eventId);
    if (!event) {
      throw new CommunityServiceError('Event not found', 404);
    }
    event.participants = event.participants.filter((id) => id !== userId);
    return event;
  }

  public cancelEvent(eventId: string, actorId: string, role: string): CommunityEvent {
    const event = this.events.get(eventId);
    if (!event) {
      throw new CommunityServiceError('Event not found', 404);
    }
    if (event.hostId !== actorId && !isModeratorRole(role)) {
      throw new CommunityServiceError('Only the event host or a moderator can cancel', 403);
    }
    event.cancelled = true;
    return event;
  }

  // ── User Content Sharing ─────────────────────────────────────────────────

  public listSharedContent(filters?: {
    type?: SharedContentType;
    tag?: string;
    includeHidden?: boolean;
  }): SharedContentItem[] {
    const tag = filters?.tag?.trim().toLowerCase();
    return Array.from(this.sharedContent.values())
      .filter((c) => (filters?.includeHidden ? true : !c.hidden))
      .filter((c) => (filters?.type ? c.type === filters.type : true))
      .filter((c) => (tag ? c.tags.includes(tag) : true))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public shareContent(input: {
    authorId: string;
    type: SharedContentType;
    title: string;
    summary: string;
    body: string;
    tags?: string[];
  }): SharedContentItem {
    this.assertNotMuted(input.authorId);
    if (input.title.trim().length < 3 || input.body.trim().length < 5) {
      throw new CommunityServiceError('Shared content requires a valid title and body', 400);
    }
    const profile = this.ensureProfile(input.authorId);
    const item: SharedContentItem = {
      id: this.nextId('cnt'),
      type: input.type,
      title: input.title.trim(),
      summary: input.summary.trim() || input.body.trim().slice(0, 120),
      body: input.body.trim(),
      authorId: input.authorId,
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8),
      upvoters: [],
      bookmarkers: [],
      hidden: false,
      createdAt: Date.now(),
    };
    this.sharedContent.set(item.id, item);
    profile.contentShared += 1;
    profile.reputation += 10;

    this.pushActivity(
      'content_shared',
      input.authorId,
      item.id,
      `Published ${item.type.replace('_', ' ')} "${item.title}"`,
    );
    return item;
  }

  public toggleContentUpvote(contentId: string, userId: string): SharedContentItem {
    const item = this.sharedContent.get(contentId);
    if (!item || item.hidden) {
      throw new CommunityServiceError('Content item not found', 404);
    }
    const idx = item.upvoters.indexOf(userId);
    if (idx >= 0) {
      item.upvoters.splice(idx, 1);
    } else {
      item.upvoters.push(userId);
      this.ensureProfile(item.authorId).reputation += 2;
    }
    return item;
  }

  // ── Moderation Controls (Flag / Hide / Lock / Mute with Role Checks) ────

  public flagTarget(input: {
    targetType: ModerationTargetType;
    targetId: string;
    reporterId: string;
    reason: string;
  }): ContentFlag {
    if (input.reason.trim().length < 3) {
      throw new CommunityServiceError('Flag reason must be at least 3 characters', 400);
    }
    this.assertTargetExists(input.targetType, input.targetId);
    const flag: ContentFlag = {
      id: this.nextId('flg'),
      targetType: input.targetType,
      targetId: input.targetId,
      reporterId: input.reporterId,
      reason: input.reason.trim(),
      status: 'open',
      createdAt: Date.now(),
    };
    this.flags.set(flag.id, flag);
    return flag;
  }

  private assertTargetExists(targetType: ModerationTargetType, targetId: string): void {
    if (targetType === 'thread' && this.threads.has(targetId)) return;
    if (targetType === 'content' && this.sharedContent.has(targetId)) return;
    if (targetType === 'event' && this.events.has(targetId)) return;
    if (targetType === 'reply') {
      for (const replyList of this.replies.values()) {
        if (replyList.some((r) => r.id === targetId)) return;
      }
    }
    throw new CommunityServiceError(`${targetType} ${targetId} not found`, 404);
  }

  public listFlags(role: string, status?: ContentFlag['status']): ContentFlag[] {
    this.assertModerator(role);
    return Array.from(this.flags.values())
      .filter((f) => (status ? f.status === status : true))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public setTargetHidden(input: {
    actorId: string;
    role: string;
    targetType: ModerationTargetType;
    targetId: string;
    hidden: boolean;
    reason: string;
  }): ModerationLogEntry {
    this.assertModerator(input.role);
    const reason = input.reason.trim() || 'Moderation policy enforcement';

    if (input.targetType === 'thread') {
      const thread = this.threads.get(input.targetId);
      if (!thread) throw new CommunityServiceError('Thread not found', 404);
      thread.hidden = input.hidden;
      thread.hiddenReason = input.hidden ? reason : undefined;
    } else if (input.targetType === 'content') {
      const item = this.sharedContent.get(input.targetId);
      if (!item) throw new CommunityServiceError('Content not found', 404);
      item.hidden = input.hidden;
      item.hiddenReason = input.hidden ? reason : undefined;
    } else if (input.targetType === 'event') {
      const ev = this.events.get(input.targetId);
      if (!ev) throw new CommunityServiceError('Event not found', 404);
      ev.hidden = input.hidden;
    } else if (input.targetType === 'reply') {
      let found = false;
      for (const [threadId, list] of this.replies.entries()) {
        const rep = list.find((r) => r.id === input.targetId);
        if (rep) {
          rep.hidden = input.hidden;
          rep.hiddenReason = input.hidden ? reason : undefined;
          const thr = this.threads.get(threadId);
          if (thr) {
            thr.replyCount = list.filter((r) => !r.hidden).length;
          }
          found = true;
          break;
        }
      }
      if (!found) throw new CommunityServiceError('Reply not found', 404);
    }

    return this.pushModerationLog(
      input.hidden ? 'hide' : 'unhide',
      input.actorId,
      input.targetType,
      input.targetId,
      reason,
    );
  }

  public setThreadLock(input: {
    actorId: string;
    role: string;
    threadId: string;
    locked: boolean;
    reason: string;
  }): ForumThread {
    this.assertModerator(input.role);
    const thread = this.threads.get(input.threadId);
    if (!thread) throw new CommunityServiceError('Thread not found', 404);
    thread.locked = input.locked;
    this.pushModerationLog(
      input.locked ? 'lock' : 'unlock',
      input.actorId,
      'thread',
      input.threadId,
      input.reason.trim() || (input.locked ? 'Locked by moderator' : 'Unlocked by moderator'),
    );
    return thread;
  }

  public muteUser(input: {
    actorId: string;
    role: string;
    userId: string;
    durationMinutes: number;
    reason: string;
  }): UserMuteRecord {
    this.assertModerator(input.role);
    if (input.durationMinutes < 1 || input.durationMinutes > 43_200) {
      throw new CommunityServiceError('Mute duration must be between 1 and 43200 minutes', 400);
    }
    const now = Date.now();
    const record: UserMuteRecord = {
      userId: input.userId,
      mutedBy: input.actorId,
      reason: input.reason.trim() || 'Community guideline violation',
      mutedAt: now,
      expiresAt: now + input.durationMinutes * 60_000,
    };
    this.mutes.set(input.userId, record);
    this.pushModerationLog('mute', input.actorId, 'user', input.userId, record.reason);
    return record;
  }

  public unmuteUser(input: {
    actorId: string;
    role: string;
    userId: string;
    reason?: string;
  }): { unmuted: boolean } {
    this.assertModerator(input.role);
    this.mutes.delete(input.userId);
    this.pushModerationLog(
      'unmute',
      input.actorId,
      'user',
      input.userId,
      input.reason?.trim() || 'Mute lifted by moderator',
    );
    return { unmuted: true };
  }

  public isUserMuted(userId: string): boolean {
    const rec = this.mutes.get(userId);
    if (!rec) return false;
    if (Date.now() >= rec.expiresAt) {
      this.mutes.delete(userId);
      return false;
    }
    return true;
  }

  public listActiveMutes(role: string): UserMuteRecord[] {
    this.assertModerator(role);
    const now = Date.now();
    const active: UserMuteRecord[] = [];
    for (const [uid, rec] of this.mutes.entries()) {
      if (rec.expiresAt > now) {
        active.push(rec);
      } else {
        this.mutes.delete(uid);
      }
    }
    return active;
  }

  public resolveFlag(input: {
    actorId: string;
    role: string;
    flagId: string;
    decision: 'resolved' | 'dismissed';
    hideTarget?: boolean;
    note?: string;
  }): ContentFlag {
    this.assertModerator(input.role);
    const flag = this.flags.get(input.flagId);
    if (!flag) throw new CommunityServiceError('Flag not found', 404);

    flag.status = input.decision;
    flag.resolvedBy = input.actorId;
    flag.resolvedAt = Date.now();
    flag.resolutionNote = input.note?.trim() || input.decision;

    if (input.decision === 'resolved' && input.hideTarget) {
      this.setTargetHidden({
        actorId: input.actorId,
        role: input.role,
        targetType: flag.targetType,
        targetId: flag.targetId,
        hidden: true,
        reason: flag.resolutionNote,
      });
    }

    this.pushModerationLog(
      input.decision === 'resolved' ? 'flag_resolved' : 'flag_dismissed',
      input.actorId,
      'flag',
      flag.id,
      flag.resolutionNote,
    );
    return flag;
  }

  public getModerationLog(role: string): ModerationLogEntry[] {
    this.assertModerator(role);
    return [...this.moderationLog];
  }
}
