# Community Discussion and Social Features

The Stellar Nebula Nomad Community Hub provides player-to-player discussion forums, public profiles, social activity feeds, schedulable community events, user-generated content sharing, and role-checked moderation tooling.

## Architecture

- **Backend Service**: `backend/analytics-api/src/community-service.ts` (`CommunityService`)
- **REST API**: `backend/analytics-api/src/community-routes.ts` mounted at `/api/community`
- **Frontend Utilities**: `frontend/src/utils/community.ts`
- **Frontend Components**:
  - `DiscussionForum` — Categorized threads (`general`, `strategy`, `trading`, `guilds`, `guides`, `announcements`), search, nested replies, upvotes, pinning, locking, flagging.
  - `PlayerProfileCard` — Display name, editable bio, guild tag, badges, reputation, follower/following graph, and mute status.
  - `SocialActivityFeed` — Global and following-scoped activity stream filterable by action type.
  - `CommunityEventsPanel` — Schedule expeditions, tournaments, trading fairs, guild meetups, and AMAs with capacity limits and RSVP tracking.
  - `ContentSharingGallery` — Share strategy guides, ship builds, nebula maps, and fan art with tag filters and upvoting.
  - `ModerationPanel` — Moderator/admin console to resolve or dismiss flags, hide/restore targets, lock threads, and mute/unmute users.
- **Unified Views**: `CommunityHub` (`frontend/src/views/CommunityHub.tsx`) and `ContentPlatform` (`frontend/src/views/ContentPlatform.tsx`).

## REST API Endpoints

### Discussions & Replies
- `GET /api/community/threads?category=&search=` — List visible threads (moderators may pass `includeHidden=true`).
- `POST /api/community/threads` — Create a thread (blocked if caller is actively muted).
- `GET /api/community/threads/:id` — Fetch thread detail and replies.
- `POST /api/community/threads/:id/replies` — Post a reply (blocked if thread is locked or caller is muted).
- `POST /api/community/threads/:id/upvote` — Toggle upvote on a thread.

### Player Profiles & Social Graph
- `GET /api/community/profiles` — List profiles ordered by reputation.
- `GET /api/community/profiles/:userId` — Fetch profile and active mute state.
- `PUT /api/community/profiles/me` — Update caller's display name, bio, or guild tag.
- `POST /api/community/profiles/:userId/follow` — Follow or unfollow another pilot.

### Social Activity Feed
- `GET /api/community/feed?scope=all|following&type=&limit=50` — Fetch recent community activity.

### Schedulable Community Events
- `GET /api/community/events` — List scheduled events.
- `POST /api/community/events` — Schedule a new event with start/end validation and participant cap.
- `POST /api/community/events/:id/rsvp` — RSVP to an event (returns `409 Conflict` when full).
- `DELETE /api/community/events/:id/rsvp` — Cancel RSVP.
- `POST /api/community/events/:id/cancel` — Cancel an event (host or moderator/admin only).

### User Content Sharing
- `GET /api/community/content?type=&tag=` — List shared guides, ship builds, nebula maps, and fan art.
- `POST /api/community/content` — Publish new community content.
- `POST /api/community/content/:id/upvote` — Toggle upvote on a content item.

### Moderation Controls
- `POST /api/community/moderation/flags` — Any authenticated player can flag a `thread`, `reply`, `content`, or `event`.
- `GET /api/community/moderation/flags` — List flags *(moderator/admin only)*.
- `POST /api/community/moderation/flags/:id/resolve` — Resolve or dismiss a flag with optional `hideTarget: true` *(moderator/admin only)*.
- `POST /api/community/moderation/hide` — Hide or restore any target *(moderator/admin only)*.
- `POST /api/community/moderation/threads/:id/lock` — Lock or unlock a thread *(moderator/admin only)*.
- `POST /api/community/moderation/mutes` — Mute a user for a bounded duration (1–43,200 minutes) *(moderator/admin only)*.
- `DELETE /api/community/moderation/mutes/:userId` — Unmute a user *(moderator/admin only)*.
- `GET /api/community/moderation/mutes` — List active mutes *(moderator/admin only)*.
- `GET /api/community/moderation/log` — Retrieve chronological moderation audit log *(moderator/admin only)*.

## Role Verification

Elevated moderation actions require both a valid moderator/admin role (`moderator`, `admin`, `super_admin`) and trusted server credentials (`x-admin-key` or `Authorization: Bearer <secret>`). Spoofed `x-user-role` headers without valid credentials downgrade to `player` and receive `403 Forbidden` on moderation endpoints.
