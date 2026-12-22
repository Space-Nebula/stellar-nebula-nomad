import request from 'supertest';
import { createApp } from '../src/index';
import { MetricsCollector } from '../src/metrics-collector';

describe('Analytics API', () => {
  const adminSecret = 'stellar-admin-secret-2026';

  test('health endpoint is accessible without auth', async () => {
    const app = createApp(new MetricsCollector());
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('blocks unauthenticated access to analytics overview', async () => {
    const app = createApp(new MetricsCollector());
    const res = await request(app).get('/api/analytics/overview');
    expect(res.status).toBe(403);
    expect(res.body.error).toContain('Admin role required');
  });

  test('allows authenticated access with x-admin-key and returns all metric categories', async () => {
    const app = createApp(new MetricsCollector());
    const res = await request(app)
      .get('/api/analytics/overview?timeframe=month')
      .set('x-admin-key', adminSecret);
    expect(res.status).toBe(200);
    expect(res.body.timeframe).toBe('month');
    expect(res.body.systemHealth).toBeDefined();
    expect(res.body.userMetrics).toBeDefined();
    expect(res.body.economicMetrics).toBeDefined();
    expect(res.body.gameMetrics).toBeDefined();
    expect(res.body.socialMetrics).toBeDefined();
    expect(res.body.engagementMetrics).toBeDefined();
    expect(res.body.performanceMetrics).toBeDefined();
  });

  test('allows authenticated access with Bearer token', async () => {
    const app = createApp(new MetricsCollector());
    const res = await request(app)
      .get('/api/analytics/system-health')
      .set('Authorization', `Bearer ${adminSecret}`);
    expect(res.status).toBe(200);
    expect(res.body.contractStatus).toBe('healthy');
    expect(res.body.transactionSuccessRate).toBeGreaterThan(95);
  });

  test('serves engagement and performance metrics endpoints', async () => {
    const app = createApp(new MetricsCollector());
    const engagement = await request(app)
      .get('/api/analytics/engagement-metrics?timeframe=week')
      .set('x-admin-key', adminSecret);
    expect(engagement.status).toBe(200);
    expect(engagement.body.stickinessRatioPct).toBeGreaterThan(0);
    expect(engagement.body.featureAdoption.length).toBeGreaterThan(0);

    const perf = await request(app)
      .get('/api/analytics/performance-metrics')
      .set('x-admin-key', adminSecret);
    expect(perf.status).toBe(200);
    expect(perf.body.rpcLatencyMs.p95).toBeGreaterThan(0);
    expect(perf.body.endpointBreakdown.length).toBeGreaterThan(0);
  });

  test('scales timeframe metrics for today vs year and supports custom date range', async () => {
    const app = createApp(new MetricsCollector());
    const todayRes = await request(app)
      .get('/api/analytics/economic-metrics?timeframe=today')
      .set('x-admin-key', adminSecret);
    const yearRes = await request(app)
      .get('/api/analytics/economic-metrics?timeframe=year')
      .set('x-admin-key', adminSecret);

    expect(todayRes.status).toBe(200);
    expect(yearRes.status).toBe(200);
    expect(yearRes.body.totalResourcesCreated.Fuel).toBeGreaterThan(
      todayRes.body.totalResourcesCreated.Fuel,
    );

    const customRes = await request(app)
      .get('/api/analytics/overview?timeframe=custom&startDate=2026-09-01&endDate=2026-09-14')
      .set('x-admin-key', adminSecret);
    expect(customRes.status).toBe(200);
    expect(customRes.body.dateRange).toEqual({
      startDate: '2026-09-01',
      endDate: '2026-09-14',
    });
  });

  test('ingests live analytics events and reflects them in aggregated metrics', async () => {
    const collector = new MetricsCollector();
    const app = createApp(collector);

    const before = await request(app)
      .get('/api/analytics/game-metrics')
      .set('x-admin-key', adminSecret);
    const scansBefore = before.body.nebulaScansPerformed;

    const ingest = await request(app)
      .post('/api/analytics/events')
      .set('x-admin-key', adminSecret)
      .send({ type: 'scan', value: 5, latencyMs: 35 });
    expect(ingest.status).toBe(201);
    expect(ingest.body.recorded).toBe(true);

    const after = await request(app)
      .get('/api/analytics/game-metrics')
      .set('x-admin-key', adminSecret);
    expect(after.body.nebulaScansPerformed).toBe(scansBefore + 5);

    const bad = await request(app)
      .post('/api/analytics/events')
      .set('x-admin-key', adminSecret)
      .send({ type: 'unknown_event' });
    expect(bad.status).toBe(400);
  });

  test('exports CSV reports for economic, engagement, and performance sections', async () => {
    const app = createApp(new MetricsCollector());
    const economic = await request(app)
      .get('/api/analytics/export-csv?section=economic')
      .set('x-admin-key', adminSecret);
    expect(economic.status).toBe(200);
    expect(economic.headers['content-type']).toContain('text/csv');
    expect(economic.text).toContain('Date,FuelPrice,OrePrice,CrystalPrice');

    const engagement = await request(app)
      .get('/api/analytics/export-csv?section=engagement')
      .set('x-admin-key', adminSecret);
    expect(engagement.status).toBe(200);
    expect(engagement.text).toContain('Feature,ActiveUsers,AdoptionRatePct');

    const perf = await request(app)
      .get('/api/analytics/export-csv?section=performance')
      .set('x-admin-key', adminSecret);
    expect(perf.status).toBe(200);
    expect(perf.text).toContain('Endpoint,AvgMs,P95Ms,ErrorRatePct,RPM');
  });

  test('exports JSON report and sanitizes invalid section names', async () => {
    const app = createApp(new MetricsCollector());
    const res = await request(app)
      .get('/api/analytics/export-json?section=performance&timeframe=week')
      .set('x-admin-key', adminSecret);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('analytics_performance.json');
    expect(res.body.section).toBe('performance');
    expect(res.body.data.rpcLatencyMs).toBeDefined();

    const invalid = await request(app)
      .get('/api/analytics/export-json?section=../evil')
      .set('x-admin-key', adminSecret);
    expect(invalid.status).toBe(200);
    expect(invalid.body.section).toBe('overview');
  });

  test('rejects removed hardcoded test backdoor token', async () => {
    const res = await request(app)
      .get('/api/analytics/overview')
      .set('Authorization', 'Bearer admin-test-token');
    expect(res.status).toBe(403);
  });

  test('sanitizes untrusted section query parameter in Content-Disposition header', async () => {
    const res = await request(app)
      .get('/api/analytics/export-csv?section=economic%22;evil=1')
      .set('x-admin-key', adminSecret);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="analytics_overview.csv"');
  });
});
