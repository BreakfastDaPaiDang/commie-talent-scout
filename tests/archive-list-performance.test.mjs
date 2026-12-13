import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { fixture } from './d1-fixture.mjs';
import { Archives } from '../app/server/archives.ts';
import { Tags } from '../app/server/tags.ts';

test('archive list loads counts and visible tags in one D1 trip, including empty scopes', async (t) => {
  const f = fixture();
  t.after(f.close);
  const service = new Archives(f.env, f.actor, 'web');
  const tags = new Tags(f.env, f.actor, 'web');
  const definitions = f.sqlite
    .prepare(
      "SELECT t.id FROM tags t JOIN tag_categories c ON c.id=t.category_id WHERE c.type='person' AND t.enabled=1 LIMIT 4",
    )
    .all();
  for (let n = 0; n < 2; n++) {
    const a = await service.create({ type: 'person', name: '虚构列表 ' + n, request_id: uuid() });
    await tags.batch({
      archive_id: a.id,
      expected_version: 1,
      changes: definitions.map(({ id }) => ({ tag_id: id, action: 'add' })),
      request_id: uuid(),
    });
  }
  const db = f.env.DB;
  let trips = 0;
  const wrap = (statement) => ({
    statement,
    bind: (...args) => wrap(statement.bind(...args)),
    all: () => {
      trips++;
      return statement.all();
    },
    first: () => {
      trips++;
      return statement.first();
    },
  });
  const reader = new Archives(
    {
      ...f.env,
      DB: {
        prepare: (sql) => wrap(db.prepare(sql)),
        batch: (statements) => {
          trips++;
          return db.batch(statements.map((s) => s.statement));
        },
      },
    },
    f.actor,
    'web',
  );
  const input = { type: 'person', person_scope: 'external', closed_history: '30', limit: 1 };
  const first = await reader.list(input);
  assert.equal(trips, 1);
  assert.deepEqual(first.counts, { all: 2, mine: 0, unread: 0 });
  assert.equal(first.archives[0].tag_summary.total, 4);
  assert.equal(first.archives[0].tag_summary.tags.length, 3);
  assert.ok(!JSON.stringify(first).includes('tag_summary_json'));
  assert.ok(first.next_cursor);
  const second = await reader.list({ ...input, before: first.next_cursor });
  assert.equal(trips, 2);
  assert.equal(second.counts, undefined);
  assert.notEqual(second.archives[0].id, first.archives[0].id);
  const empty = await reader.list({ ...input, scope: 'unread', query: '虚构列表' });
  assert.equal(trips, 3);
  assert.deepEqual(empty.archives, []);
  assert.deepEqual(empty.counts, first.counts);
});
