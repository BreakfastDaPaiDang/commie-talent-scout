import { useEffect, useState } from 'react';
import { api } from './api';

export function UnreadBadge({ onCount }: { onCount?: (total: number) => void } = {}) {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false,
      sequence = 0,
      timer: ReturnType<typeof setTimeout>;
    const load = () => {
      const n = ++sequence;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.visibilityState === 'visible')
          void api<{ total: number }>('/notifications/summary')
            .then((r) => {
              if (!cancelled && n === sequence) {
                setTotal(r.total);
                onCount?.(r.total);
              }
            })
            .catch(() => {});
      }, 250);
    };
    load();
    window.addEventListener('cts-reading-confirmed', load);
    window.addEventListener('cts-messages-read', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('cts-reading-confirmed', load);
      window.removeEventListener('cts-messages-read', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [onCount]);
  return <>{total !== null && total > 0 && <span className="nav-unread">{total}</span>}</>;
}
