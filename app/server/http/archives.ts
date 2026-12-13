import { PersonnelRecognition } from '../personnel-recognition.ts';
import { MemberRemovalReview } from '../member-removal-review.ts';
import { ArchiveReading } from '../archive-reading.ts';
import type { Hono } from 'hono';
import { authenticate } from '../auth.ts';
import { type Env } from '../types.ts';
import { Members } from '../members.ts';
import { Archives } from '../archives.ts';
import { backfillMember } from '../historical-member-backfill.ts';

export function registerArchivesRoutes(app: Hono<{ Bindings: Env }>) {
  app.get('/api/personnel-recognition/:id', async (c) =>
    c.json(
      await new PersonnelRecognition(c.env, await authenticate(c.req.raw, c.env), 'web').summary({
        archive_id: c.req.param('id'),
      }),
    ),
  );
  app.post('/api/personnel-recognition/recognize', async (c) =>
    c.json(
      await new PersonnelRecognition(c.env, await authenticate(c.req.raw, c.env), 'web').recognize(await c.req.json()),
    ),
  );
  app.post('/api/personnel-recognition/withdraw', async (c) =>
    c.json(
      await new PersonnelRecognition(c.env, await authenticate(c.req.raw, c.env), 'web').withdraw(await c.req.json()),
    ),
  );
  app.get('/api/member-removal-review/:id', async (c) =>
    c.json(
      await new MemberRemovalReview(c.env, await authenticate(c.req.raw, c.env), 'web').summary({
        archive_id: c.req.param('id'),
      }),
    ),
  );
  app.post('/api/member-removal-review/propose', async (c) =>
    c.json(
      await new MemberRemovalReview(c.env, await authenticate(c.req.raw, c.env), 'web').propose(await c.req.json()),
    ),
  );
  app.post('/api/archives/backfill-member', async (c) =>
    c.json(await backfillMember(c.env, await authenticate(c.req.raw, c.env), 'web', await c.req.json())),
  );
  app.get('/api/archives', async (c) =>
    c.json(
      await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').list({
        ...c.req.query(),
        tag_ids: c.req.query('tag_ids')?.split(',').filter(Boolean) ?? [],
      }),
    ),
  );
  app.get('/api/members', async (c) =>
    c.json(await new Members(c.env, await authenticate(c.req.raw, c.env), 'web').directory(c.req.query())),
  );
  app.post('/api/archives/delete', async (c) =>
    c.json(await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').setDeleted(await c.req.json(), true)),
  );
  app.post('/api/archives/restore', async (c) =>
    c.json(
      await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').setDeleted(await c.req.json(), false),
    ),
  );
  app.post('/api/archives/state', async (c) =>
    c.json(await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').setState(await c.req.json())),
  );
  app.post('/api/archives/reopen', async (c) =>
    c.json(await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').reopen(await c.req.json())),
  );
  app.post('/api/archives/create', async (c) =>
    c.json(await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').create(await c.req.json())),
  );
  app.post('/api/archives/update', async (c) =>
    c.json(await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').update(await c.req.json())),
  );
  app.get('/api/archives/:id/events', async (c) =>
    c.json(
      await new Archives(c.env, await authenticate(c.req.raw, c.env), 'web').events({
        ...c.req.query(),
        id: c.req.param('id'),
      }),
    ),
  );
  app.get('/api/archives/:id', async (c) => {
    const actor = await authenticate(c.req.raw, c.env),
      id = c.req.param('id'),
      result = await new Archives(c.env, actor, 'web').detail(id);
    return c.json({ ...result, archive_reading: await new ArchiveReading(c.env, actor).deliver(id) });
  });
}
