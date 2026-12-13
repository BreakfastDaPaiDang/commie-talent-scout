import { Reading } from '../reading.ts';
import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';
import { Observations } from '../observations.ts';
import { Drafts } from '../drafts.ts';
import { Messages } from '../messages.ts';
import { Notifications } from '../notifications.ts';

export function registerObservationsRoutes(app: Hono<{ Bindings: Env }>) {
  app.post('/api/observations/create', async (c) =>
    c.json(await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').create(await c.req.json())),
  );
  app.get('/api/drafts', async (c) => c.json(await new Drafts(c.env, await authenticate(c.req.raw, c.env)).list()));
  app.get('/api/drafts/:id', async (c) =>
    c.json(await new Drafts(c.env, await authenticate(c.req.raw, c.env)).get(c.req.param('id'))),
  );
  app.post('/api/drafts/save', async (c) =>
    c.json(await new Drafts(c.env, await authenticate(c.req.raw, c.env)).save(await c.req.json())),
  );
  for (const [action, deleted] of [
    ['delete', true],
    ['restore', false],
  ] as const)
    app.post('/api/observations/' + action, async (c) =>
      c.json(
        await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').setDeleted(
          await c.req.json(),
          deleted,
        ),
      ),
    );
  app.post('/api/observations/update', async (c) =>
    c.json(await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').update(await c.req.json())),
  );
  app.get('/api/reading', async (c) =>
    c.json(await new Reading(c.env, await authenticate(c.req.raw, c.env)).summary()),
  );
  app.get('/api/reading/events', async (c) =>
    c.json(await new Reading(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.post('/api/reading/confirm', async (c) =>
    c.json(
      await new Notifications(c.env, await authenticate(c.req.raw, c.env)).confirm({
        ...(await c.req.json()),
        mode: 'event',
      }),
    ),
  );
  app.post('/api/reading/archive', async (c) =>
    c.json(
      await new Notifications(c.env, await authenticate(c.req.raw, c.env)).confirm({
        ...(await c.req.json()),
        mode: 'archive',
      }),
    ),
  );
  app.get('/api/messages', async (c) =>
    c.json(await new Messages(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.get('/api/messages/summary', async (c) =>
    c.json(await new Messages(c.env, await authenticate(c.req.raw, c.env)).summary()),
  );
  app.get('/api/notifications/summary', async (c) =>
    c.json(await new Notifications(c.env, await authenticate(c.req.raw, c.env)).summary()),
  );
  app.get('/api/notifications', async (c) =>
    c.json(await new Notifications(c.env, await authenticate(c.req.raw, c.env)).list(c.req.query())),
  );
  app.post('/api/notifications/confirm', async (c) =>
    c.json(await new Notifications(c.env, await authenticate(c.req.raw, c.env)).confirm(await c.req.json())),
  );
  app.post('/api/messages/read', async (c) =>
    c.json(await new Messages(c.env, await authenticate(c.req.raw, c.env)).markRead(await c.req.json())),
  );
  app.get('/api/events/:id', async (c) =>
    c.json(await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').event(c.req.param('id'))),
  );
  app.get('/api/observations', async (c) =>
    c.json(await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').list(c.req.query())),
  );
  app.get('/api/observations/:id/versions', async (c) =>
    c.json(
      await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').versions({
        ...c.req.query(),
        id: c.req.param('id'),
      }),
    ),
  );
  app.get('/api/observations/:id', async (c) =>
    c.json(
      await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').detail(
        c.req.param('id'),
        c.req.query('version') ? Number(c.req.query('version')) : undefined,
      ),
    ),
  );
  app.get('/api/archives/:id/timeline', async (c) =>
    c.json(
      await new Observations(c.env, await authenticate(c.req.raw, c.env), 'web').timeline({
        ...c.req.query(),
        id: c.req.param('id'),
      }),
    ),
  );
}
