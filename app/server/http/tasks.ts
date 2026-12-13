import { WorkTaskLabels } from '../work-task-labels.ts';
import { generateMemberMonthlyFollowUps } from '../member-monthly-follow-ups.ts';
import { generateArchiveFollowUps } from '../archive-follow-ups.ts';
import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';
import { WorkTasks } from '../work-tasks.ts';

export function registerTasksRoutes(app: Hono<{ Bindings: Env }>) {
  app.get('/api/work-task-labels', async (c) =>
    c.json(await new WorkTaskLabels(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.post('/api/work-task-labels/create', async (c) =>
    c.json(await new WorkTaskLabels(c.env, await authenticate(c.req.raw, c.env)).create(await c.req.json())),
  );
  app.get('/api/work-tasks', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').list(c.req.query())),
  );
  app.post('/api/work-tasks/create', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').create(await c.req.json())),
  );
  app.post('/api/work-tasks/claim', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').claim(await c.req.json())),
  );
  app.post('/api/work-tasks/assign', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').assign(await c.req.json())),
  );
  app.get('/api/work-tasks/:id/history', async (c) =>
    c.json(
      await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').history({
        ...c.req.query(),
        id: c.req.param('id'),
      }),
    ),
  );
  app.get('/api/work-tasks/:id', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').detail(c.req.param('id'))),
  );
  app.post('/api/work-tasks/edit', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').edit(await c.req.json())),
  );
  app.post('/api/work-tasks/extend', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').extend(await c.req.json())),
  );
  app.post('/api/work-tasks/reopen', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').reopen(await c.req.json())),
  );
  app.post('/api/work-tasks/comments/create', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').addComment(await c.req.json())),
  );
  app.post('/api/work-tasks/comments/edit', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').editComment(await c.req.json())),
  );
  app.post('/api/work-tasks/comments/delete', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').deleteComment(await c.req.json())),
  );
  app.post('/api/work-tasks/comments/restore', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').restoreComment(await c.req.json())),
  );
  app.post('/api/work-tasks/complete', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').complete(await c.req.json())),
  );
  app.post('/api/work-tasks/release', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').release(await c.req.json())),
  );
  app.post('/api/work-tasks/cancel', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').cancel(await c.req.json())),
  );
  app.post('/api/work-tasks/member-monthly/generate', async (c) =>
    c.json(await generateMemberMonthlyFollowUps(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.post('/api/work-tasks/archive-follow-up/generate', async (c) =>
    c.json(await generateArchiveFollowUps(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.post('/api/archives/refer', async (c) =>
    c.json(await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').refer(await c.req.json())),
  );
  app.post('/api/archives/confirm-membership', async (c) =>
    c.json(
      await new WorkTasks(c.env, await authenticate(c.req.raw, c.env), 'web').confirmMembership(await c.req.json()),
    ),
  );
}
