import { type PersonScope } from "../../rules/archive-states";
import { useEffect, useRef, useState } from 'react';
import type { Member } from '../api';
import { archiveRowsPath, readPage } from '../navigation/page-requests';
import type { Preference, Kind, ListArchive } from './types';
export function useArchiveList({
  actor,
  type,
  personScope,
  trash,
  detailOnly,
  pref
}: {
  actor?: Member;
  type: Kind;
  personScope: PersonScope;
  trash: boolean;
  detailOnly: boolean;
  pref: Preference;
}) {
  const [items, setItems] = useState<ListArchive[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState<'foreground' | 'background' | null>('foreground'),
    [pendingRead, setPendingRead] = useState(false),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    let confirmedTimer: ReturnType<typeof setTimeout>, staleTimer: ReturnType<typeof setTimeout>;
    const confirmed = () => {
      clearTimeout(confirmedTimer);
      confirmedTimer = setTimeout(() => setPendingRead(true), 750);
    };
    const stale = () => {
      clearTimeout(confirmedTimer);
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => setRevision(n => n + 1), 750);
    };
    window.addEventListener('cts-reading-confirmed', confirmed);
    window.addEventListener('cts-reading-stale', stale);
    return () => {
      clearTimeout(confirmedTimer);
      clearTimeout(staleTimer);
      window.removeEventListener('cts-reading-confirmed', confirmed);
      window.removeEventListener('cts-reading-stale', stale);
    };
  }, []);
  async function load(before?: string, refreshLoaded = false) {
    request.current?.abort();
    const controller = new AbortController(),
      target = refreshLoaded ? Math.max(30, items.length) : 30;
    request.current = controller;
    setPendingRead(false);
    setLoading(refreshLoaded ? 'background' : 'foreground');
    setError('');
    try {
      const collected: ListArchive[] = [];
      let next = before ?? null,
        totals: Record<string, number> | undefined;
      do {
        const r = await readPage<{
          archives: ListArchive[];
          next_cursor: string | null;
          counts?: Record<string, number>;
        }>(
          archiveRowsPath(type, personScope, trash, pref, Math.min(100, target - collected.length), next),
          controller.signal,
          !next && !refreshLoaded ? actor : undefined,
        );
        if (controller.signal.aborted) return;
        collected.push(...r.archives);
        next = r.next_cursor;
        if (r.counts) totals = r.counts;
      } while (refreshLoaded && next && collected.length < target);
      setItems(old => before ? [...new Map([...old, ...collected].map(a => [a.id, a])).values()] : collected);
      setCursor(next);
      if (totals) setCounts(totals);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(null);
      }
    }
  }
  const periodicReload = useRef(() => {});
  periodicReload.current = () => {
    if (!detailOnly && !request.current && document.visibilityState === 'visible' && !document.querySelector('dialog[open]')) void load(undefined, true);
  };
  useEffect(() => {
    const refresh = () => periodicReload.current(),
      timer = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  useEffect(() => {
    if (!detailOnly) void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [type, personScope, pref.query, pref.scope, pref.status, pref.member_id, pref.closed, pref.closed_history, pref.tag_ids.join(','), revision, detailOnly]);
  // An acknowledgement changes unread counts, not the detail snapshot. Let an in-flight page finish first.
  useEffect(() => {
    if (pendingRead && !loading && !detailOnly && !request.current) void load(undefined, true);
  }, [pendingRead, loading, detailOnly]);
  return {
    revision,
    setError,
    items,
    cursor,
    loading: loading === 'foreground',
    error,
    counts,
    load,
    refresh: () => setRevision(n => n + 1)
  };
}
