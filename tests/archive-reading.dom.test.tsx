import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const id = 'b880c0af-ddb4-4005-9e7e-8e9b0e48dac1',
  ticket = '9584fe0a-7eaf-45c7-b198-61bf7b40ac5f';
const actor = {
  id: '00863713-2463-471a-925f-ad9c2f5eeb91',
  username: 'fixture',
  name: '虚构测试成员',
  role: 'member' as const,
  must_change_password: false,
  version: 1,
  qq: null,
  avatar_id: null,
};
const archive = {
  id,
  type: 'person',
  name: '虚构整档阅读',
  status: '视奸观察',
  closed: false,
  deleted: false,
  version: 1,
  contacts: [],
  links: [],
  members: [],
  bindings: {},
  tags: [],
  avatar_id: null,
  observation_count: 45,
  latest_observation: '正文',
  updated_at: '2026-09-08T12:00:00Z',
};
const delivery = { ticket, archive_id: id, through_seq: 50 };
function environment() {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
      url: 'http://localhost/?archive=' + id,
      pretendToBeVisual: true,
    }),
    w = dom.window;
  for (const key of [
    'window',
    'document',
    'HTMLElement',
    'HTMLImageElement',
    'Event',
    'CustomEvent',
    'location',
    'history',
    'localStorage',
    'sessionStorage',
  ])
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? w : (w as unknown as Record<string, unknown>)[key],
      configurable: true,
      writable: true,
    });
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.HTMLElement.prototype.getClientRects = function () {
    return { length: 1 } as DOMRectList;
  };
  const root = createRoot(w.document.getElementById('root')!);
  return {
    w,
    root,
    async close() {
      await act(async () => root.unmount());
      dom.window.close();
    },
  };
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
function otherResponse(url: string) {
  return Response.json(
    url.includes('/personnel-recognition/')
      ? {
          count: 0,
          eligible: false,
          can_recognize: false,
          quota: { remaining: 0 },
          round: null,
          round_number: 1,
          mine: null,
          votes: [],
          task_id: null,
        }
      : url.includes('/timeline')
        ? { events: [], next_cursor: null }
        : url.includes('/members')
          ? { members: [], next_cursor: null }
          : url.includes('/drafts')
            ? { drafts: [], draft: null }
            : url.includes('/archives?')
              ? { archives: [archive], counts: { all: 1, mine: 0, unread: 1 }, next_cursor: null }
              : url.includes('/material-capacity')
                ? { count: 0 }
                : { tags: [], next_cursor: null },
  );
}

test('a successful foreground detail acknowledges the archive once; background refresh does not consume a newer opening snapshot', async () => {
  const f = environment(),
    sent: string[] = [],
    confirmed: unknown[] = [];
  let detailReads = 0,
    listReads = 0;
  const { ArchivesPage } = await import('../app/client/ArchivesPage');
  globalThis.fetch = async (url, options) => {
    const path = String(url);
    if (path.startsWith('/api/archives?')) listReads++;
    if (path === '/api/archives/' + id) {
      detailReads++;
      return Response.json({
        archive,
        archive_reading: {
          ...delivery,
          ticket: detailReads === 1 ? ticket : '8b4c3ef3-9522-4f7d-aa66-7b97ebd80477',
          through_seq: detailReads === 1 ? 50 : 51,
        },
      });
    }
    if (path === '/api/notifications/confirm') {
      assert.equal(JSON.parse(String(options?.body)).mode, 'archive');
      sent.push(JSON.parse(String(options?.body)).ticket);
      return Response.json({
        member_id: actor.id,
        archive_id: id,
        through_seq: 50,
        confirmed: true,
        unread_event_ids: [],
      });
    }
    return otherResponse(path);
  };
  f.w.addEventListener('cts-archive-reading-confirmed', (e) => confirmed.push((e as CustomEvent).detail));
  try {
    await act(async () => f.root.render(<ArchivesPage actor={actor} type="person" />));
    await settle();
    assert.deepEqual(sent, [ticket]);
    assert.deepEqual(confirmed, [
      { member_id: actor.id, archive_id: id, through_seq: 50, confirmed: true, unread_event_ids: [] },
    ]);
    await act(async () => {
      f.w.dispatchEvent(new f.w.CustomEvent('cts-reading-confirmed', { detail: [] }));
      await new Promise((r) => setTimeout(r, 850));
    });
    await settle();
    assert.equal(listReads, 2);
    assert.equal(detailReads, 1, 'read confirmation refreshes the counts without another detail ticket');
    await act(async () => {
      f.w.dispatchEvent(new f.w.CustomEvent('cts-reading-stale'));
      await new Promise((r) => setTimeout(r, 850));
    });
    await settle();
    assert.equal(detailReads, 2, 'stale content still needs a fresh detail');
    assert.deepEqual(sent, [ticket], 'the original open is retained across count and detail refreshes');
  } finally {
    await f.close();
  }
});

test('archive acknowledgement waits for a visible uncovered detail and retries transient failure using exactly the same ticket', async () => {
  const f = environment(),
    { ArchiveRead, ArchiveReadingScope, ReadBoundary } = await import('../app/client/Reading'),
    container = React.createRef<HTMLDivElement>(),
    sent: string[] = [];
  let shown = false,
    observerCount = 0;
  Object.assign(globalThis, {
    IntersectionObserver: class {
      constructor() {
        observerCount++;
      }
      observe() {}
      disconnect() {}
    },
  });
  f.w.HTMLElement.prototype.getClientRects = function () {
    return { length: shown ? 1 : 0 } as DOMRectList;
  };
  Object.defineProperty(f.w.document, 'visibilityState', { value: 'hidden', configurable: true });
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), '/api/notifications/confirm');
    sent.push(JSON.parse(String(options?.body)).ticket);
    return sent.length === 1
      ? Response.json({ error: { code: 'UNAVAILABLE', message: '一次虚构中断' } }, { status: 503 })
      : Response.json({ member_id: actor.id, archive_id: id, through_seq: 50, confirmed: true, unread_event_ids: [] });
  };
  try {
    await act(async () =>
      f.root.render(
        <div ref={container}>
          <ArchiveReadingScope.Provider value={true}>
            <ArchiveRead delivery={delivery} container={container} />
            <ReadBoundary reading={{ event_id: 'body', ticket: 'individual' }} />
          </ArchiveReadingScope.Provider>
        </div>,
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    assert.equal(sent.length, 0);
    assert.equal(observerCount, 0, 'the web opening suppresses legacy per-event auto-reading');
    Object.defineProperty(f.w.document, 'visibilityState', { value: 'visible', configurable: true });
    await act(async () => f.w.document.dispatchEvent(new f.w.Event('visibilitychange')));
    assert.equal(sent.length, 0, 'hidden mobile detail does not count as opening');
    shown = true;
    const dialog = f.w.document.createElement('dialog');
    dialog.open = true;
    f.w.document.body.appendChild(dialog);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    assert.equal(sent.length, 0);
    dialog.remove();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    assert.deepEqual(sent, [ticket]);
    assert.match(f.w.document.body.textContent!, /正在重试/);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5400));
    });
    assert.deepEqual(sent, [ticket, ticket]);
    assert.doesNotMatch(f.w.document.body.textContent!, /正在重试/);
  } finally {
    await f.close();
  }
});

test('failed or superseded detail responses never acknowledge an archive', async () => {
  const f = environment(),
    { ArchivesPage } = await import('../app/client/ArchivesPage');
  let release!: (r: Response) => void;
  const delayed = new Promise<Response>((resolve) => {
      release = resolve;
    }),
    sent: string[] = [];
  globalThis.fetch = async (url) => {
    const path = String(url);
    if (path === '/api/archives/' + id) return delayed;
    if (path === '/api/notifications/confirm') {
      sent.push(path);
      return Response.json({});
    }
    return otherResponse(path);
  };
  try {
    await act(async () => f.root.render(<ArchivesPage actor={actor} type="person" />));
    assert.equal(sent.length, 0);
    const close = f.w.document.querySelector<HTMLButtonElement>('button[aria-label="关闭档案详情"]')!;
    await act(async () => close.click());
    await act(async () => release(Response.json({ archive, archive_reading: delivery })));
    await settle();
    assert.equal(sent.length, 0);
    await act(async () => f.root.unmount());
  } finally {
    release(Response.json({ archive, archive_reading: delivery }));
    await f.close();
  }
});

test('an older unread-count response cannot restore a badge after the latest archive confirmation cleared it', async () => {
  const f = environment(),
    { UnreadBadge } = await import('../app/client/UnreadBadge');
  let release!: (r: Response) => void;
  const pending = new Promise<Response>((r) => {
    release = r;
  });
  let calls = 0;
  globalThis.fetch = async () => (++calls === 1 ? pending : Response.json({ total: 0 }));
  try {
    await act(async () => f.root.render(<UnreadBadge />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 550));
    });
    assert.equal(calls, 1);
    await act(async () => {
      f.w.dispatchEvent(new f.w.CustomEvent('cts-reading-confirmed', { detail: [] }));
      await new Promise((r) => setTimeout(r, 550));
    });
    assert.equal(calls, 2);
    await act(async () => release(Response.json({ total: 4 })));
    assert.equal(f.w.document.querySelectorAll('.nav-unread').length, 0);
  } finally {
    release(Response.json({ total: 4 }));
    await f.close();
  }
});

function update(key: string, seq: number, archiveId = id) {
  return {
    id: 'archive:' + key,
    source: 'archive',
    created_at: '2026-09-08T12:00:00Z',
    read: false,
    data: {
      id: key,
      seq,
      archive_id: archiveId,
      archive_name: archiveId === id ? archive.name : '另一档案',
      type: 'person',
      kind: 'archive.created',
      actor_id: 'writer',
      actor_name: '作者',
    },
  };
}
function feed(notifications: ReturnType<typeof update>[], next_cursor: string | null = null) {
  return Response.json({ notifications, snapshot: 'snapshot', next_cursor });
}
async function inbox(load: (path: string) => Response | Promise<Response>, url = '/unread') {
  const f = environment();
  f.w.history.replaceState(null, '', url);
  globalThis.fetch = async (url) => load(String(url));
  const { NotificationCenter } = await import('../app/client/NotificationCenter');
  await act(async () => f.root.render(<NotificationCenter actor={actor} onNavigate={() => {}} />));
  return {
    ...f,
    rows: () => [...f.w.document.querySelectorAll<HTMLButtonElement>('.inbox-list .update-row')],
    confirm: async (member_id: string, unread_event_ids: string[] = []) =>
      act(async () => {
        f.w.dispatchEvent(
          new f.w.CustomEvent('cts-archive-reading-confirmed', {
            detail: { member_id, archive_id: id, through_seq: 50, confirmed: true, unread_event_ids },
          }),
        );
      }),
  };
}

test('opening an archive acknowledges its grouped events without reading another archive', async () => {
  const entries = [update('a', 50), update('b', 49), update('c', 48, '459e49d6-f943-41b9-8a3c-f21ed41c5d6a')];
  let confirmations = 0;
  const f = await inbox((path) => {
    if (path.startsWith('/api/notifications?')) return feed(entries);
    if (path === '/api/archives/' + id) return Response.json({ archive, archive_reading: delivery });
    if (path === '/api/notifications/confirm') {
      confirmations++;
      return Response.json({
        member_id: actor.id,
        archive_id: id,
        through_seq: 50,
        confirmed: true,
        unread_event_ids: [],
      });
    }
    if (path.startsWith('/api/events/')) return Response.json({ event: entries[0].data });
    return otherResponse(path);
  });
  try {
    assert.equal(confirmations, 0);
    assert.equal(f.rows().length, 2);
    await act(async () => f.rows()[0].click());
    await settle();
    assert.equal(confirmations, 1);
    assert.deepEqual(
      f.rows().map((r) => r.classList.contains('read')),
      [true, false],
    );
  } finally {
    await f.close();
  }
});

test('inbox refresh retains the opening boundary and shows new unread events', async () => {
  let page = 0;
  const f = await inbox(() => feed([update('event' + page, 50 + page++)]));
  try {
    await f.confirm(actor.id);
    assert.ok(f.rows()[0].classList.contains('read'));
    await act(async () => f.w.document.querySelector<HTMLButtonElement>('[aria-label="刷新消息"]')!.click());
    assert.equal(page, 2);
    assert.equal(f.rows()[0].classList.contains('read'), false);
  } finally {
    await f.close();
  }
});

test('only this member can acknowledge an archive and the server can exclude individual events', async () => {
  const f = await inbox(() => feed([update('first', 50), update('protected', 49)]));
  try {
    await f.confirm('other');
    assert.equal(f.rows()[0].classList.contains('read'), false);
    await f.confirm(actor.id, ['protected']);
    assert.equal(f.rows()[0].classList.contains('read'), false);
    await f.confirm(actor.id);
    assert.ok(f.rows()[0].classList.contains('read'));
  } finally {
    await f.close();
  }
});

test('a late page cannot displace an explicit inbox selection', async () => {
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => (release = resolve));
  const f = await inbox((path) => {
    if (path.includes('cursor=next')) return pending;
    if (path.startsWith('/api/notifications?')) return feed([update('chosen', 50)], 'next');
    if (path === '/api/archives/' + id) return Response.json({ archive, archive_reading: null });
    if (path.startsWith('/api/events/')) return Response.json({ event: update('chosen', 50).data });
    return otherResponse(path);
  }, '/messages?notification=archive%3Alate');
  try {
    await act(async () => f.rows()[0].click());
    await act(async () => release(feed([update('late', 30, 'other')])));
    assert.equal(new URLSearchParams(f.w.location.search).get('notification'), 'archive:chosen');
    assert.equal(f.w.document.querySelector('.entity-heading h1')?.textContent, archive.name);
  } finally {
    await f.close();
  }
});

test('paginated inbox reconciles newly loaded events against the earlier confirmation', async () => {
  const f = await inbox((path) =>
    path.includes('cursor=next') ? feed([update('older', 24)]) : feed([update('first', 50)], 'next'),
  );
  try {
    await f.confirm(actor.id);
    await act(async () => f.w.document.querySelector<HTMLButtonElement>('.archive-load')!.click());
    assert.ok(f.rows().length > 0);
    assert.ok(f.rows().every((r) => r.classList.contains('read')));
    assert.equal(f.w.document.querySelector('.archive-load'), null);
  } finally {
    await f.close();
  }
});

test('replaced filters abort old list requests and focus events share a background refresh', async () => {
  const f = environment();
  const { useArchiveList } = await import('../app/client/archives/useArchiveList');
  const { defaults } = await import('../app/client/archives/preferences');
  const pending: { signal: AbortSignal; resolve: (r: Response) => void }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_, options) =>
    new Promise<Response>((resolve) => pending.push({ signal: options!.signal!, resolve }));
  function List({ query }: { query: string }) {
    const { items, loading } = useArchiveList({
      type: 'person',
      personScope: 'external',
      detailOnly: false,
      trash: false,
      pref: { ...defaults, query },
    });
    return <div>{loading ? 'loading' : items[0]?.name}</div>;
  }
  const page = (name: string) => Response.json({ archives: [{ ...archive, name }], next_cursor: null });
  try {
    await act(async () => f.root.render(<List query="" />));
    await act(async () => f.root.render(<List query="new" />));
    assert.equal(pending[0].signal.aborted, true);
    await act(async () => pending[1].resolve(page('new')));
    await act(async () => pending[0].resolve(page('stale')));
    await act(async () => {
      f.w.dispatchEvent(new f.w.Event('focus'));
      f.w.document.dispatchEvent(new f.w.Event('visibilitychange'));
    });
    assert.equal(pending.length, 3);
    assert.equal(f.w.document.body.textContent, 'new');
    await act(async () => pending[2].resolve(page('updated')));
    assert.equal(f.w.document.body.textContent, 'updated');
  } finally {
    globalThis.fetch = original;
    await f.close();
  }
});
