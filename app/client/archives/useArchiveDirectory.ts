import { useEffect, useState } from 'react';
import { api } from "../api";
import type { BoundMember } from "../../shared/archives";
export function useArchiveDirectory(enabled: boolean) {
  const [directory, setDirectory] = useState<BoundMember[]>([]),
    [directoryError, setDirectoryError] = useState(''),
    [directoryRetry, setDirectoryRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setDirectoryError('');
    void (async () => {
      const all = await loadMembers(() => cancelled);
      if (!cancelled) setDirectory(all);
    })().catch(e => {
      if (!cancelled) setDirectoryError('成员筛选暂不可用：' + e.message);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, directoryRetry]);
  return {
    directory,
    directoryError,
    setDirectoryRetry
  };
}

export async function loadMembers(cancelled: () => boolean) {
  let before: string | null = null,
    all: BoundMember[] = [];
  do {
    const r: {
      members: BoundMember[];
      next_cursor: string | null;
    } = await api('/members?' + new URLSearchParams({
      limit: '100',
      ...(before ? {
        before
      } : {})
    }));
    all.push(...r.members);
    before = r.next_cursor;
  } while (before && !cancelled());
  return all;
}
