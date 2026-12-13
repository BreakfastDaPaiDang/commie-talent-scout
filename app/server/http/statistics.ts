import { Resources } from '../resources.ts';
import { catalogMode } from '../catalog-bridge.ts';
import { weeklyReport } from '../weekly-report.ts';
import { WorkRecommendations } from '../work-recommendations.ts';
import { statistics } from '../statistics.ts';
import { WorkOverview } from '../work-overview.ts';
import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';

export function registerStatisticsRoutes(app: Hono<{ Bindings: Env }>) {
  app.get('/api/statistics', async (c) =>
    c.json(await statistics(c.env, await authenticate(c.req.raw, c.env), c.req.query())),
  );
  app.get('/api/work-overview/recommendations', async (c) =>
    c.json(await new WorkRecommendations(c.env, await authenticate(c.req.raw, c.env)).read(c.req.query())),
  );
  app.get('/api/resources', async (c) =>
    c.json(await new Resources(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.get('/api/resources/authority', async (c) => {
    await authenticate(c.req.raw, c.env);
    return c.json({ mode: await catalogMode(c.env) });
  });
  app.post('/api/resources/save', async (c) =>
    c.json(await new Resources(c.env, await authenticate(c.req.raw, c.env)).save(await c.req.json())),
  );
  app.get('/api/work-overview', async (c) =>
    c.json(await new WorkOverview(c.env, await authenticate(c.req.raw, c.env)).read(c.req.query())),
  );
  app.post('/api/work-overview/save', async (c) =>
    c.json(await new WorkOverview(c.env, await authenticate(c.req.raw, c.env)).save(await c.req.json())),
  );
  app.get('/api/statistics/weekly-report', async (c) =>
    c.json(await weeklyReport(c.env, await authenticate(c.req.raw, c.env), c.req.query())),
  );
  app.get('/api/statistics/link', async (c) => {
    await authenticate(c.req.raw, c.env);
    return c.json({ url: c.env.APP_ORIGIN + '/statistics' });
  });
}
