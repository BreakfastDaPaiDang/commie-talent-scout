import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';
import { createCredential, listCredentials, revokeCredential } from '../credentials.ts';
import { getCall, listCalls } from '../mcp-journal.ts';
import { TaskReview } from '../task-review.ts';
import { Members } from '../members.ts';
import { getRequestResult } from '../commands.ts';

export function registerAdministrationRoutes(app: Hono<{ Bindings: Env }>) {
  app.get('/api/connections', async (c) => c.json(await listCredentials(c.env, await authenticate(c.req.raw, c.env))));
  app.post('/api/connections', async (c) =>
    c.json(await createCredential(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.post('/api/connections/revoke', async (c) =>
    c.json(await revokeCredential(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.get('/api/admin/calls', async (c) =>
    c.json(await listCalls(c.env, await authenticate(c.req.raw, c.env), c.req.query())),
  );
  app.get('/api/admin/calls/:id', async (c) =>
    c.json(await getCall(c.env, await authenticate(c.req.raw, c.env), c.req.param('id'))),
  );
  app.get('/api/admin/tasks', async (c) =>
    c.json(await new TaskReview(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.get('/api/admin/tasks/:id', async (c) =>
    c.json(
      await new TaskReview(c.env, await authenticate(c.req.raw, c.env)).detail({
        ...c.req.query(),
        id: c.req.param('id'),
      }),
    ),
  );
  app.get('/api/admin/usage', async (c) =>
    c.json(await new TaskReview(c.env, await authenticate(c.req.raw, c.env)).statistics(c.req.query())),
  );
  app.get('/api/admin/members', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').list(c.req.query())),
  );
  app.post('/api/admin/members/create', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').create(await c.req.json())),
  );
  app.post('/api/admin/members/reset-password', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').resetPassword(await c.req.json())),
  );
  app.post('/api/admin/members/frozen', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').setFrozen(await c.req.json())),
  );
  app.post('/api/admin/members/role', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').setRole(await c.req.json())),
  );
  app.post('/api/admin/members/profile', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').updateProfile(await c.req.json())),
  );
  app.get('/api/admin/members/:id/history', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').history(c.req.param('id'))),
  );
  app.get('/api/admin/members/:id', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').detail(c.req.param('id'))),
  );
  app.get('/api/commands/:id', async (c) =>
    c.json(await getRequestResult(c.env, await authenticate(c.req.raw, c.env), c.req.param('id'))),
  );
}
