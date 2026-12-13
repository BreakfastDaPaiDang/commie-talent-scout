import { monthStartInBeijing } from '../../rules/task-book';
import { useEffect, useRef, useState } from 'react';
import type { Member } from '../api';
import type { Task } from '../../shared/work-tasks';
import { fetchTaskList, type ClosedRange } from './queries';

export function useTaskList(actor: Member, range: ClosedRange | 'book') {
  const book = range === 'book';
  // The task page rerenders every minute. Refresh server totals on month rollover.
  const month = monthStartInBeijing();
  const [result, setResult] = useState<Awaited<ReturnType<typeof fetchTaskList>> & { book: boolean }>(),
    [partial, setPartial] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const [query, setQuery] = useState(''),
    [searchTasks, setSearchTasks] = useState<Task[] | null>(null),
    [searching, setSearching] = useState(false),
    [searchError, setSearchError] = useState('');
  const active = useRef<AbortController | null>(null);

  async function load() {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setLoading(true);
    setPartial(false);
    setError('');
    try {
      const page = await fetchTaskList(actor, range, request.signal, '', first => {
        if (request.signal.aborted) return;
        setResult(old => old?.book === book && old.tasks.length >= first.tasks.length ? old : { ...first, book });
        setPartial(true);
      });
      if (!request.signal.aborted) setResult({ ...page, book });
    } catch (e) {
      if (!request.signal.aborted) setError((e as Error).message);
    } finally {
      if (!request.signal.aborted) { setPartial(false); setLoading(false); }
    }
  }
  useEffect(() => {
    void load();
    return () => active.current?.abort();
  }, [revision, range, actor.id, month]);
  useEffect(() => {
    setSearchError('');
    setSearchTasks(query.trim() ? [] : null);
    setSearching(!!query.trim());
    if (!query.trim()) return;
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const page = await fetchTaskList(actor, range, request.signal, query.trim(), first => {
          if (!request.signal.aborted) setSearchTasks(first.tasks);
        });
        if (!request.signal.aborted) setSearchTasks(page.tasks);
      } catch (e) {
        if (!request.signal.aborted) setSearchError((e as Error).message);
      } finally {
        if (!request.signal.aborted) setSearching(false);
      }
    }, 200);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [query, revision, range, actor.id]);
  const current = result?.book === book ? result : undefined;
  return {
    tasks: current?.tasks ?? [],
    completions: current?.completions,
    ready: !!current,
    partial,
    loading: loading || (!current && !error),
    error,
    query,
    setQuery,
    searchTasks,
    searching,
    searchError,
    load,
    refresh: () => setRevision(n => n + 1),
  };
}
