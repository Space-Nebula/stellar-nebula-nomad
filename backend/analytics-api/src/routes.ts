import { Router, Response } from 'express';
import { requireAdminRole, AuthenticatedRequest } from './auth';
import {
  AnalyticsEventInput,
  MetricsCollector,
  normalizeExportSection,
  TimeframeQuery,
} from './metrics-collector';

const VALID_EVENT_TYPES: ReadonlySet<AnalyticsEventInput['type']> = new Set([
  'scan',
  'trade',
  'ship_mint',
  'upgrade',
  'session',
  'error',
  'tutorial_complete',
]);

function extractTimeframeQuery(req: AuthenticatedRequest): TimeframeQuery {
  return {
    timeframe: typeof req.query.timeframe === 'string' ? req.query.timeframe : 'week',
    startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
    endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
  };
}

export const createAnalyticsRouter = (collector: MetricsCollector): Router => {
  const router = Router();

  // Protect all analytics endpoints with admin role verification
  router.use(requireAdminRole);

  router.get('/overview', (req: AuthenticatedRequest, res: Response) => {
    const data = collector.getFullAnalytics(extractTimeframeQuery(req));
    res.json(data);
  });

  router.get('/system-health', (_req: AuthenticatedRequest, res: Response) => {
    const data = collector.getSystemHealth();
    res.json(data);
  });

  router.get('/user-metrics', (req: AuthenticatedRequest, res: Response) => {
    const data = collector.getUserMetrics(extractTimeframeQuery(req));
    res.json(data);
  });

  router.get('/economic-metrics', (req: AuthenticatedRequest, res: Response) => {
    const data = collector.getEconomicMetrics(extractTimeframeQuery(req));
    res.json(data);
  });

  router.get('/game-metrics', (_req: AuthenticatedRequest, res: Response) => {
    const data = collector.getGameMetrics();
    res.json(data);
  });

  router.get('/social-metrics', (_req: AuthenticatedRequest, res: Response) => {
    const data = collector.getSocialMetrics();
    res.json(data);
  });

  router.get('/engagement-metrics', (req: AuthenticatedRequest, res: Response) => {
    const data = collector.getEngagementMetrics(extractTimeframeQuery(req));
    res.json(data);
  });

  router.get('/performance-metrics', (_req: AuthenticatedRequest, res: Response) => {
    const data = collector.getPerformanceMetrics();
    res.json(data);
  });

  router.post('/events', (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as Partial<AnalyticsEventInput> | undefined;
    if (!body || typeof body.type !== 'string' || !VALID_EVENT_TYPES.has(body.type)) {
      res.status(400).json({
        error:
          'Invalid analytics event type. Expected one of: scan, trade, ship_mint, upgrade, session, error, tutorial_complete',
      });
      return;
    }

    const result = collector.recordEvent({
      type: body.type,
      value: typeof body.value === 'number' ? body.value : undefined,
      latencyMs: typeof body.latencyMs === 'number' ? body.latencyMs : undefined,
      timestamp: typeof body.timestamp === 'number' ? body.timestamp : Date.now(),
      metadata: body.metadata,
    });
    res.status(201).json(result);
  });

  router.get('/export-csv', (req: AuthenticatedRequest, res: Response) => {
    const section = normalizeExportSection(
      typeof req.query.section === 'string' ? req.query.section : 'overview',
    );
    const csvData = collector.generateCsv(section, extractTimeframeQuery(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=analytics_${section}.csv`);
  const ALLOWED_CSV_SECTIONS = new Set([
    'overview',
    'economic',
    'user',
    'game',
    'social',
    'system',
  ]);

  router.get('/export-csv', (req: AuthenticatedRequest, res: Response) => {
    const rawSection = typeof req.query.section === 'string' ? req.query.section.trim() : 'overview';
    const section = ALLOWED_CSV_SECTIONS.has(rawSection) ? rawSection : 'overview';
    const csvData = collector.generateCsv(section);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="analytics_${section}.csv"`);
    res.send(csvData);
  });

  router.get('/export-json', (req: AuthenticatedRequest, res: Response) => {
    const section = normalizeExportSection(
      typeof req.query.section === 'string' ? req.query.section : 'overview',
    );
    const payload = collector.generateJsonExport(section, extractTimeframeQuery(req));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=analytics_${section}.json`);
    res.json(payload);
  });

  return router;
};
