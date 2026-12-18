import request from 'supertest';
import { createApp } from '../src/index';
import { AdminService } from '../src/admin-service';
import { MetricsCollector } from '../src/metrics-collector';

describe('Comprehensive Admin Panel API (#725)', () => {
  const adminSecret = 'stellar-admin-secret-2026';

  const makeApp = () => {
    const metrics = new MetricsCollector();
    return createApp(metrics, { admin: new AdminService(metrics) });
  };

  test('enforces authentication (401) and strict RBAC permissions (403)', async () => {
    const app = makeApp();

    const unauth = await request(app).get('/api/admin/users');
    expect(unauth.status).toBe(401);

    // Viewer can read analytics overview & config, but cannot read users or pause system
    const viewerOverview = await request(app)
      .get('/api/admin/analytics-overview')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'viewer');
    expect(viewerOverview.status).toBe(200);
    expect(viewerOverview.body.kpis.dau).toBeGreaterThan(0);

    const viewerUsers = await request(app)
      .get('/api/admin/users')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'viewer');
    expect(viewerUsers.status).toBe(403);

    // Moderator cannot write config or pause system
    const modPause = await request(app)
      .post('/api/admin/emergency/pause')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'moderator')
      .send({ reason: 'Unauthorized pause attempt' });
    expect(modPause.status).toBe(403);

    // Regular admin cannot reassign RBAC roles (super_admin only)
    const adminRbac = await request(app)
      .patch('/api/admin/users/usr-drifter/role')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ role: 'moderator', reason: 'Attempt promotion' });
    expect(adminRbac.status).toBe(403);
  });

  test('supports user management, RBAC assignment, and rate-limit resets with audit trail', async () => {
    const app = makeApp();

    const suspend = await request(app)
      .patch('/api/admin/users/usr-drifter/status')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .set('x-admin-id', 'ops-admin-1')
      .send({ status: 'suspended', reason: 'Suspicious wash trading activity' });
    expect(suspend.status).toBe(200);
    expect(suspend.body.status).toBe('suspended');

    const promote = await request(app)
      .patch('/api/admin/users/usr-vega/role')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'super_admin')
      .set('x-admin-id', 'root-admin')
      .send({ role: 'admin', reason: 'On-call promotion' });
    expect(promote.status).toBe(200);
    expect(promote.body.role).toBe('admin');

    const reset = await request(app)
      .post('/api/admin/users/usr-drifter/reset-rate-limits')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ reason: 'False positive resolved' });
    expect(reset.status).toBe(200);
    expect(reset.body.rateLimitStrikes).toBe(0);
  });

  test('processes moderation queue items', async () => {
    const app = makeApp();

    const review = await request(app)
      .post('/api/admin/moderation/queue/mq-1/review')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'moderator')
      .send({ decision: 'rejected', note: 'Confirmed phishing link removed' });
    expect(review.status).toBe(200);
    expect(review.body.status).toBe('rejected');
  });

  test('validates runtime configuration updates and supports revision rollback', async () => {
    const app = makeApp();

    const invalid = await request(app)
      .patch('/api/admin/config')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ maxBatchSize: 5000, reason: 'Too large' });
    expect(invalid.status).toBe(400);

    const updated = await request(app)
      .patch('/api/admin/config')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ maxBatchSize: 200, rewardMultiplierBps: 15_000, reason: 'Event weekend boost' });
    expect(updated.status).toBe(200);
    expect(updated.body.revision).toBe(2);
    expect(updated.body.maxBatchSize).toBe(200);

    const rolled = await request(app)
      .post('/api/admin/config/rollback')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ targetRevision: 1, reason: 'Revert after event' });
    expect(rolled.status).toBe(200);
    expect(rolled.body.revision).toBe(3);
    expect(rolled.body.maxBatchSize).toBe(100);
  });

  test('manages system controls, emergency pause/unpause delay, circuit breakers, and audit log', async () => {
    const app = makeApp();

    const toggle = await request(app)
      .post('/api/admin/system/feature-flags')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ flag: 'bridge', enabled: false, reason: 'Scheduled bridge upgrade' });
    expect(toggle.status).toBe(200);
    expect(toggle.body.featureFlags.bridge).toBe(false);

    // Pause system
    const pause = await request(app)
      .post('/api/admin/emergency/pause')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ reason: 'Anomalous oracle price deviation detected' });
    expect(pause.status).toBe(200);
    expect(pause.body.paused).toBe(true);

    // Cannot unpause immediately as regular admin without waiting out timelock
    const blockedUnpause = await request(app)
      .post('/api/admin/emergency/unpause')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ reason: 'Early resume attempt' });
    expect(blockedUnpause.status).toBe(409);

    // Schedule unpause with 0s delay for test recovery or force as super_admin
    const forced = await request(app)
      .post('/api/admin/emergency/unpause')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'super_admin')
      .send({ reason: 'Oracle feed restored and verified', force: true });
    expect(forced.status).toBe(200);
    expect(forced.body.paused).toBe(false);

    // Trip subsystem circuit breaker
    const breaker = await request(app)
      .post('/api/admin/emergency/circuit-breakers/trading')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin')
      .send({ state: 'open', reason: 'High slippage spike' });
    expect(breaker.status).toBe(200);
    expect(breaker.body.state).toBe('open');

    // Audit trail captures emergency actions
    const audit = await request(app)
      .get('/api/admin/audit-log?category=emergency')
      .set('x-admin-key', adminSecret)
      .set('x-admin-role', 'admin');
    expect(audit.status).toBe(200);
    expect(audit.body.entries.length).toBeGreaterThanOrEqual(3);
  });
});
