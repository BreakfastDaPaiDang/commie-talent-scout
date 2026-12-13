import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../app/client/api';
import { receiptClient } from '../app/client/receipt-client';

test('catalog and knowledge preserve separate retry identities and resolve lost responses via receipts', async (t) => {
  const ids: string[] = [];
  const paths: string[] = [];
  let recover = false;
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    paths.push(url);
    if (options.method === 'POST') {
      ids.push(JSON.parse(String(options.body)).request_id);
      throw new Error('response lost');
    }
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'same-origin');
    return Response.json({ result: recover ? { saved: true } : null });
  });
  const catalog = receiptClient('catalog'),
    knowledge = receiptClient('knowledge');
  const input = { name: 'demo' };
  await assert.rejects(catalog.write('/save', input), { retryOnly: true });
  await assert.rejects(knowledge.write('/save', input), /response lost/);
  recover = true;
  assert.deepEqual(await catalog.write('/save', input), { saved: true });
  assert.deepEqual(await knowledge.write('/save', input), { saved: true });
  assert.equal(ids[0], ids[2]);
  assert.equal(ids[1], ids[3]);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(paths[1], '/api/catalog/requests/' + ids[0]);
  assert.equal(paths[3], '/api/knowledge-workspace/requests/' + ids[1]);
  await catalog.write('/save', input);
  assert.notEqual(ids[4], ids[0]);
});

test('secondary service rejection preserves the main session and releases definitive failures', async (t) => {
  const ids: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    if (options.method === 'POST') ids.push(JSON.parse(String(options.body)).request_id);
    return Response.json({ error: { code: 'NO_ACCESS', message: 'denied' } }, { status: 401 });
  });
  for (const service of ['catalog', 'knowledge'] as const) {
    const client = receiptClient(service);
    for (let i = 0; i < 2; i++)
      await assert.rejects(
        client.write('/save', {}),
        (error) => error instanceof ApiError && error.code === 'NO_ACCESS' && error.status === 401,
      );
  }
  assert.equal(new Set(ids).size, 4);
});
