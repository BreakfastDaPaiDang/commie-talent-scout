import { api, type Member } from '../api';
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
  if (path !== '/members' && path !== '/tasks') return;
  const url =
    path === '/members'
      ? archiveRowsPath('person', 'members', false, actor ? preferences(`cts:${actor.id}:person:社员`) : defaults, 30)
      : tasksPath(true, 0, '', selected);
  prepareFirstPage(url, (signal) => api(url, undefined, signal));
}

export async function readPage<T>(url: string, signal: AbortSignal, actor?: Member): Promise<T> {
  const result = actor && (await takeFirstPage<T>(url, actor, signal));
  signal.throwIfAborted();
  return result ?? api<T>(url, undefined, signal);
}
