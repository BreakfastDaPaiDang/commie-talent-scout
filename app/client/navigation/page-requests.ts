import { requestJson, type Member } from '../api';
import { prepareFirstPage, takeFirstPage } from '../first-page';
import { defaults, preferences } from '../archives/preferences';
import type { Kind, Preference } from '../archives/types';
import type { PersonScope } from '../../rules/archive-states';

export function archiveRowsPath(
  type: Kind,
  personScope: PersonScope,
  trash: boolean,
  pref: Preference,
  limit: number,
  before?: string | null,
) {
  const members = personScope === 'members';
  return (
    '/archives?' +
    new URLSearchParams({
      type,
      person_scope: personScope,
      view: 'rows',
      member_status: members ? pref.status : '',
      deleted: String(trash),
      query: pref.query,
      scope: trash ? 'all' : pref.scope,
      status: members ? '' : pref.status,
      member_id: pref.member_id,
      closed: members ? 'all' : pref.closed,
      closed_history: trash || members ? 'all' : pref.closed_history,
      tag_ids: pref.tag_ids.join(','),
      limit: String(limit),
      ...(before ? { before } : {}),
    })
  );
}

export function tasksPath(book: boolean, offset: number, query: string, selected?: string | null, since?: string) {
  return (
    '/work-tasks?' +
    new URLSearchParams({
      compact: '1',
      scope: 'all',
      state: 'all',
      limit: '100',
      offset: String(offset),
      ...(book ? { view: 'book' } : since ? { view: 'hall', since } : {}),
      ...(query ? { query } : {}),
      ...(book && selected && !query ? { selected } : {}),
    })
  );
}

export function prepareRoute(path: string, actor?: Member, selected?: string | null) {
  let url: string;
  if (path === '/tasks') {
    url = tasksPath(true, 0, '', selected);
  } else if (path === '/members' || path === '/people' || path === '/organizations') {
    const type = path === '/organizations' ? 'org' : 'person';
    const scope = path === '/members' ? 'members' : type === 'org' ? 'all' : 'external';
    const pref = actor ? preferences(`cts:${actor.id}:${type}:${scope === 'members' ? '社员' : 'archives'}`) : defaults;
    url = archiveRowsPath(type, scope, false, pref, 30);
  } else return;
  prepareFirstPage(url, (signal) => requestJson('main', url, undefined, signal, 'preload'));
}

export async function readPage<T>(url: string, signal: AbortSignal, actor?: Member, revalidate = !!actor): Promise<T> {
  const result = actor && (await takeFirstPage<T>(url, actor, signal));
  signal.throwIfAborted();
  return result ?? requestJson<T>('main', url, undefined, signal, revalidate ? 'revalidate' : undefined);
}
