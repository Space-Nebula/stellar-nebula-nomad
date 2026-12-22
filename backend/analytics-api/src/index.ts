import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { MetricsCollector } from './metrics-collector';
import { createAnalyticsRouter } from './routes';
import { CommunityService } from './community-service';
import { createCommunityRouter } from './community-routes';
import { AdminService } from './admin-service';
import { createAdminRouter } from './admin-routes';

dotenv.config();

export interface CreateAppServices {
  community?: CommunityService;
  admin?: AdminService;
}

export const createApp = (collector?: MetricsCollector, services?: CreateAppServices) => {
  const app = express();
  const metrics = collector || new MetricsCollector();
  const community = services?.community || new CommunityService();
  const admin = services?.admin || new AdminService(metrics);

  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'analytics-api' });
  });

  app.use('/api/analytics', createAnalyticsRouter(metrics));
  app.use('/api/community', createCommunityRouter(community));
  app.use('/api/admin', createAdminRouter(admin));

  return app;
};

if (require.main === module) {
  const port = process.env.ANALYTICS_PORT || 3001;
  const app = createApp();
  app.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Analytics API listening on port ${port}`);
  });
}
