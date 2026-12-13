import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { fixture } from './d1-fixture.mjs';
import { formalActor } from './personnel-fixture.mjs';
import { digest } from '../app/server/types.ts';
import worker from '../app/server/index.ts';
import { personalTaskCompletions } from '../app/rules/task-book.ts';
import { prepareFirstPage, takeFirstPage, discardFirstPage } from '../app/client/first-page.ts';

async function setup(t) {
  const f = fixture();
  t.after(f.close);
  const token = uuid();
  f.sqlite.prepare('UPDATE credentials SET hash=? WHERE id=?').run(await digest(token), f.actor.credential_id);
  const get = async (path) => {
    const response = await worker.fetch(
      new Request(f.env.APP_ORIGIN + '/api/' + path, {
        headers: { Authorization: 'Bearer ' + token },
      }),
      f.env,
      { waitUntil() {} },
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  return { ...f, get };
}

test('task book filters before pagination and keeps personal counts, deep links and full hall history', async (t) => {
  const f = await setup(t);
  const { sqlite, actor, get } = f;
  const other = formalActor(f);
  const old = '2020-01-01T00:00:00.000Z',
    at = new Date().toISOString();
  const insert = sqlite.prepare(`INSERT INTO work_tasks(id,kind,title,purpose,delivery,source,status,owner_id,
    deadline_at,created_by,created_at,updated_at,completed_at,priority,archive_id)
    VALUES(?,'custom',?,'test','test','manual',?,?,'2099-01-01',?,?,?,?,?,?)`);
  function task(title, status, owner, creator, date = at, priority = 'P2', archive = null) {
    const id = uuid();
    insert.run(id, title, status, owner, creator, date, date, status === 'completed' ? date : null, priority, archive);
    return id;
  }
  const waiting = task('waiting', 'open', null, other.id, old);
  const mine = task('assigned', 'open', actor.id, other.id);
  const failed = task('failed', 'expired', other.id, actor.id);
  const cancelled = task('cancelled', 'cancelled', actor.id, other.id);
  const theirs = task('theirs', 'open', other.id, actor.id);
  const closed = task('closed', 'completed', actor.id, actor.id, old);
  task('done', 'completed', actor.id, actor.id, at, 'P0');
  task('done', 'completed', actor.id, actor.id, at, 'P1');
  task('done', 'completed', other.id, actor.id);
  const hidden = task('hidden', 'completed', actor.id, actor.id, at, 'P1', other.archiveId);
  sqlite.prepare('UPDATE archives SET deleted=1 WHERE id=?').run(other.archiveId);
  const all = await get('work-tasks?scope=all&state=all');
  const first = await get('work-tasks?view=book&limit=2');
  const second = await get('work-tasks?view=book&limit=2&offset=' + first.next_offset);
  assert.deepEqual(
    new Set([...first.tasks, ...second.tasks].map((t) => t.id)),
    new Set([waiting, mine, failed, cancelled]),
  );
  assert.deepEqual(first.completions, personalTaskCompletions(all.tasks, actor.id));
  assert.equal(first.completions.total, 3);
  assert.equal(second.completions, undefined);
  assert.equal(second.next_offset, null);
  for (const id of [closed, theirs, hidden]) {
    const result = await get('work-tasks?view=book&selected=' + id);
    assert.equal(
      result.tasks.some((t) => t.id === id),
      id !== hidden,
    );
  }
  assert.equal((await get('work-tasks?view=book&query=theirs')).tasks.length, 0);
  const recent = await get('work-tasks?state=all&view=hall&since=2021-01-01');
  assert.ok(recent.tasks.some((t) => t.id === waiting));
  assert.ok(!recent.tasks.some((t) => t.id === closed));
  assert.ok(all.tasks.some((t) => t.id === closed));
});

test('member row projection avoids private detail fields and keeps QQ and custom avatar support', async (t) => {
  const f = await setup(t);
  const ids = [formalActor(f), formalActor(f), formalActor(f)].map((a) => a.archiveId);
  f.sqlite
    .prepare('UPDATE archives SET contacts_json=? WHERE id=?')
    .run(JSON.stringify([{ type: 'qq', value: '1000001', note: 'fixture' }]), ids[1]);
  f.sqlite.prepare('UPDATE archives SET avatar_id=? WHERE id=?').run(uuid(), ids[2]);
  const path = 'archives?type=person&person_scope=members';
  const rows = await f.get(path + '&view=rows');
  assert.equal(rows.viewer.id, f.actor.id);
  assert.deepEqual(
    ids.map((id) => rows.archives.find((a) => a.id === id).has_avatar),
    [false, true, true],
  );
  assert.ok(rows.archives.every((a) => !('contacts' in a) && !('links' in a) && !('current_need' in a)));
  const full = await f.get(path);
  assert.deepEqual(rows.counts, full.counts);
  assert.ok(full.archives.find((a) => a.id === ids[1]).contacts.length);
});

test('first page reuse is single-use, scoped to the signed-in viewer and exact filters, and cancellable', async (t) => {
  t.after(discardFirstPage);
  const viewer = { id: uuid(), role: 'member', version: 2 },
    read = async () => ({ viewer });
  const signal = new AbortController().signal;
  for (const wrong of [
    { ...viewer, id: uuid() },
    { ...viewer, role: 'admin' },
    { ...viewer, version: 1 },
  ]) {
    prepareFirstPage('/members', read);
    assert.equal(await takeFirstPage('/members', wrong, signal), undefined);
  }
  prepareFirstPage('/members', read);
  assert.equal(await takeFirstPage('/members?query=new', viewer, signal), undefined);
  prepareFirstPage('/members', read);
  assert.deepEqual(await takeFirstPage('/members', viewer, signal), { viewer });
  assert.equal(await takeFirstPage('/members', viewer, signal), undefined);
  const request = new AbortController();
  prepareFirstPage('/tasks', (s) => new Promise((resolve) => s.addEventListener('abort', () => resolve(undefined))));
  const result = takeFirstPage('/tasks', viewer, request.signal);
  request.abort();
  assert.equal(await result, undefined);
});

test('conditional page reads recheck authentication and exact visible content before a 304', async (t) => {
  const f=fixture();
  t.after(f.close);
  const token=uuid(), second=uuid(), other=formalActor(f);
  const update=f.sqlite.prepare('UPDATE credentials SET hash=? WHERE id=?');
  update.run(await digest(token), f.actor.credential_id);
  update.run(await digest(second), other.credential_id);
  async function get(path,key,tag) {
    return worker.fetch(new Request(f.env.APP_ORIGIN+'/api/'+path,{headers:{Authorization:'Bearer '+key,...(tag?{'If-None-Match':tag}:{})}}),f.env,{waitUntil(){}})
  }
  for (const path of ['work-tasks?view=book&compact=1','archives?type=person&person_scope=members&view=rows']) {
    const original=await get(path,token);
    assert.equal(original.status,200);
    const tag=original.headers.get('etag');
    assert.ok(tag);
    assert.match(original.headers.get('cache-control'),/no-store/);
    const again=await get(path,token,tag);
    assert.equal(again.status,304);
    assert.equal(await again.text(),'');
    assert.equal((await get(path,second,tag)).status,200);
    assert.equal((await get(path,'missing',tag)).status,401);
    if(path.startsWith('archives')){
      f.sqlite.prepare("UPDATE archives SET version=version+1 WHERE id=?").run(other.archiveId);
      assert.equal((await get(path,token,tag)).status,200);
    }
  }
});
