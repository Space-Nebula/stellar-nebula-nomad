import request from 'supertest';
import { createApp } from '../src/index';
import { CommunityService } from '../src/community-service';
import { MetricsCollector } from '../src/metrics-collector';

describe('Community Discussion & Social API (#728)', () => {
  const adminSecret = 'stellar-admin-secret-2026';

  const makeApp = () =>
    createApp(new MetricsCollector(), { community: new CommunityService() });

  test('creates discussion threads, replies, and toggles upvotes', async () => {
    const app = makeApp();

    const created = await request(app)
      .post('/api/community/threads')
      .set('x-user-id', 'pilot-aurora')
      .send({
        category: 'strategy',
        title: 'Optimal warp fuel routing',
        body: 'Refuel at Sector 3 stations before deep-nebula jumps.',
        tags: ['fuel', 'routing'],
      });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeDefined();

    const reply = await request(app)
      .post(`/api/community/threads/${created.body.id}/replies`)
      .set('x-user-id', 'pilot-vega')
      .send({ body: 'Confirmed, saves around 12% fuel.' });
    expect(reply.status).toBe(201);

    const detail = await request(app).get(`/api/community/threads/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.replies.length).toBe(1);
    expect(detail.body.thread.replyCount).toBe(1);

    const up = await request(app)
      .post(`/api/community/threads/${created.body.id}/upvote`)
      .set('x-user-id', 'pilot-vega');
    expect(up.status).toBe(200);
    expect(up.body.upvoters).toContain('pilot-vega');
  });

  test('manages player profiles, follows, and following activity feed', async () => {
    const app = makeApp();

    const updated = await request(app)
      .put('/api/community/profiles/me')
      .set('x-user-id', 'pilot-lyra')
      .send({ displayName: 'Lyra Scout', bio: 'Mapping uncharted sectors', guildTag: 'LYRA' });
    expect(updated.status).toBe(200);
    expect(updated.body.displayName).toBe('Lyra Scout');

    const follow = await request(app)
      .post('/api/community/profiles/commander-nova/follow')
      .set('x-user-id', 'pilot-lyra');
    expect(follow.status).toBe(200);
    expect(follow.body.following).toBe(true);

    const feed = await request(app)
      .get('/api/community/feed?scope=following')
      .set('x-user-id', 'pilot-lyra');
    expect(feed.status).toBe(200);
    expect(feed.body.items.length).toBeGreaterThan(0);
  });

  test('schedules community events and enforces RSVP capacity', async () => {
    const app = makeApp();
    const now = Date.now();

    const created = await request(app)
      .post('/api/community/events')
      .set('x-user-id', 'host-1')
      .send({
        title: 'Mini Scout Race',
        description: 'Fast 2-pilot sprint',
        category: 'tournament',
        sector: 'Sector 2',
        startsAt: now + 3_600_000,
        endsAt: now + 7_200_000,
        maxParticipants: 2,
      });
    expect(created.status).toBe(201);

    const rsvp1 = await request(app)
      .post(`/api/community/events/${created.body.id}/rsvp`)
      .set('x-user-id', 'racer-2');
    expect(rsvp1.status).toBe(200);
    expect(rsvp1.body.participants.length).toBe(2);

    const rsvpFull = await request(app)
      .post(`/api/community/events/${created.body.id}/rsvp`)
      .set('x-user-id', 'racer-3');
    expect(rsvpFull.status).toBe(409);
  });

  test('supports user content sharing and tagging', async () => {
    const app = makeApp();
    const shared = await request(app)
      .post('/api/community/content')
      .set('x-user-id', 'builder-1')
      .send({
        type: 'ship_build',
        title: 'Stealth Harvester MK-II',
        summary: 'High cargo low signature',
        body: 'Equip cloaking array plus twin ore extractors.',
        tags: ['stealth', 'harvest'],
      });
    expect(shared.status).toBe(201);

    const list = await request(app).get('/api/community/content?type=ship_build&tag=stealth');
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBe(1);
    expect(list.body.items[0].title).toBe('Stealth Harvester MK-II');
  });

  test('enforces role checks on moderation controls and blocks muted users from posting', async () => {
    const app = makeApp();

    const thread = await request(app)
      .post('/api/community/threads')
      .set('x-user-id', 'spammer-1')
      .send({
        category: 'general',
        title: 'Suspicious trade link',
        body: 'Send all fuel here immediately!',
      });
    expect(thread.status).toBe(201);

    const flag = await request(app)
      .post('/api/community/moderation/flags')
      .set('x-user-id', 'pilot-vega')
      .send({
        targetType: 'thread',
        targetId: thread.body.id,
        reason: 'Phishing / spam',
      });
    expect(flag.status).toBe(201);

    // Non-moderator cannot list flags or mute users (even if spoofing x-user-role without admin key)
    const denied = await request(app)
      .get('/api/community/moderation/flags')
      .set('x-user-id', 'pilot-vega')
      .set('x-user-role', 'moderator');
    expect(denied.status).toBe(403);

    // Moderator with valid key resolves flag & hides thread
    const resolved = await request(app)
      .post(`/api/community/moderation/flags/${flag.body.id}/resolve`)
      .set('x-admin-key', adminSecret)
      .set('x-user-id', 'mod-1')
      .set('x-user-role', 'moderator')
      .send({ decision: 'resolved', hideTarget: true, note: 'Confirmed spam' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('resolved');

    const hiddenFetch = await request(app).get(`/api/community/threads/${thread.body.id}`);
    expect(hiddenFetch.status).toBe(404);

    // Moderator mutes spammer-1
    const mute = await request(app)
      .post('/api/community/moderation/mutes')
      .set('x-admin-key', adminSecret)
      .set('x-user-id', 'mod-1')
      .set('x-user-role', 'moderator')
      .send({ userId: 'spammer-1', durationMinutes: 30, reason: 'Spamming forum' });
    expect(mute.status).toBe(201);

    // Muted user is blocked from creating new threads
    const blockedPost = await request(app)
      .post('/api/community/threads')
      .set('x-user-id', 'spammer-1')
      .send({ category: 'general', title: 'Another spam post', body: 'Trying again' });
    expect(blockedPost.status).toBe(403);

    // Unmute restores ability to post
    const unmute = await request(app)
      .delete('/api/community/moderation/mutes/spammer-1')
      .set('x-admin-key', adminSecret)
      .set('x-user-id', 'mod-1')
      .set('x-user-role', 'moderator');
    expect(unmute.status).toBe(200);

    const logRes = await request(app)
      .get('/api/community/moderation/log')
      .set('x-admin-key', adminSecret)
      .set('x-user-id', 'mod-1')
      .set('x-user-role', 'moderator');
    expect(logRes.status).toBe(200);
    expect(logRes.body.entries.length).toBeGreaterThanOrEqual(3);
  });
});
