import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';
import { Images } from '../images.ts';
import { Materials } from '../materials.ts';
import { Avatars } from '../avatars.ts';

export function registerMaterialsRoutes(app: Hono<{ Bindings: Env }>) {
  app.post('/api/images/prepare', async (c) =>
    c.json(await new Images(c.env, await authenticate(c.req.raw, c.env), 'web').prepare(await c.req.json())),
  );
  app.get('/api/materials', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').list(c.req.query())),
  );
  app.get('/api/materials/:id', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').get(c.req.param('id'))),
  );
  app.get('/api/material-capacity/:id', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').capacity(c.req.param('id'))),
  );
  app.post('/api/materials/prepare', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').prepare(await c.req.json())),
  );
  app.get('/api/material-uploads/:id', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').status(c.req.param('id'))),
  );
  app.post('/api/materials/cancel', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').cancel(await c.req.json())),
  );
  app.post('/api/materials/update', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').update(await c.req.json())),
  );
  app.post('/api/materials/delete', async (c) =>
    c.json(
      await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').setDeleted(await c.req.json(), true),
    ),
  );
  app.post('/api/materials/restore', async (c) =>
    c.json(
      await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').setDeleted(await c.req.json(), false),
    ),
  );
  app.post('/api/materials/purge', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').purge(await c.req.json())),
  );
  app.post('/api/materials/quota', async (c) =>
    c.json(await new Materials(c.env, await authenticate(c.req.raw, c.env), 'web').setQuota(await c.req.json())),
  );
  app.get('/api/images/uploads/:id', async (c) =>
    c.json(await new Images(c.env, await authenticate(c.req.raw, c.env), 'web').status(c.req.param('id'))),
  );
  app.post('/api/avatars/set', async (c) =>
    c.json(await new Avatars(c.env, await authenticate(c.req.raw, c.env), 'web').set(await c.req.json())),
  );
}
