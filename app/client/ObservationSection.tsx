import { archivePath } from '../rules/archive-states';
import { TimelineTabs } from '../ui/Workspace';
import { ActivityStream } from './ActivityStream';
import { useEffect, useRef, useState } from 'react';
import { api, type Member } from './api';
import { Modal } from './Modal';
import { PageError } from './ConnectionPages';
import type { Archive } from '../shared/archives';
import type { Observation } from '../shared/observations';
import { MaterialsSection } from './MaterialsSection';
import { ObservationComposer } from './observations/ObservationComposer';
import {
  ObservationCard,
  ObservationEdit,
  ObservationVersions,
  ObservationState,
} from './observations/ObservationRecord';
import { type TimelineEvent, EventCard } from './observations/EventCard';
import './observations.css';

export type ObservationFocus = {
  event_id?: string;
  observation_id?: string;
  content_version?: number;
  query?: string;
  key: string;
};

function readingPosition(key: string) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return {
      top: typeof value === 'number' ? value : Number(value?.top ?? 0),
      pages: Math.max(1, Math.min(100, Number(value?.pages ?? 1))),
      mode:
        value?.mode === 'deleted'
          ? ('deleted' as const)
          : value?.mode === 'observations'
            ? ('observations' as const)
            : ('all' as const),
    };
  } catch {
    return { top: 0, pages: 1, mode: 'all' as const };
  }
}

export function ObservationSection({
  actor,
  archive,
  onChanged,
  focus,
}: {
  actor: Member;
  archive: Archive;
  onChanged: () => void;
  focus?: ObservationFocus;
}) {
  const [materialsOpen, setMaterialsOpen] = useState(() => {
      const p = new URLSearchParams(location.search);
      return p.get('archive') === archive.id && p.has('material');
    }),
    [materialCount, setMaterialCount] = useState(0),
    [materialsVisited, setMaterialsVisited] = useState(false);
  const paneScroll = useRef({ timeline: 0, materials: 0 });
  useEffect(() => {
    let stopped = false;
    api<{ count: number }>('/material-capacity/' + archive.id)
      .then((r) => {
        if (!stopped) setMaterialCount(r.count);
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [archive.id, archive.version]);
  function switchPane(value: string) {
    const panel = document.querySelector('.archive-detail-panel');
    if (panel) paneScroll.current[materialsOpen ? 'materials' : 'timeline'] = panel.scrollTop;
    const next = value === 'materials';
    setMaterialsOpen(next);
    if (next) setMaterialsVisited(true);
    else changeMode(value as typeof mode);
    requestAnimationFrame(() => {
      if (panel) panel.scrollTop = paneScroll.current[next ? 'materials' : 'timeline'];
    });
  }
  const positionKey = `cts:${actor.id}:${archive.id}:reading`,
    initialPosition = useRef(readingPosition(positionKey));
  const [mode, setMode] = useState<'all' | 'observations' | 'deleted'>(initialPosition.current.mode),
    [events, setEvents] = useState<TimelineEvent[]>([]),
    [records, setRecords] = useState<Observation[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [edit, setEdit] = useState<Observation | null>(null),
    [history, setHistory] = useState<Observation | null>(null),
    [busy, setBusy] = useState(false),
    [stateTarget, setStateTarget] = useState<Observation | null>(null);
  const serial = useRef(0),
    restored = useRef(!!focus || materialsOpen),
    pages = useRef(0);
  const [focused, setFocused] = useState<TimelineEvent | Observation | null>(null),
    [focusError, setFocusError] = useState(''),
    [focusRetry, setFocusRetry] = useState(0);
  useEffect(() => {
    setFocused(null);
    setFocusError('');
    if (!focus?.event_id && !focus?.observation_id) return;
    restored.current = true;
    let cancelled = false;
    const path = focus.event_id
      ? '/events/' + focus.event_id
      : `/observations/${focus.observation_id}${focus.content_version ? `?version=${focus.content_version}` : ''}`;
    api<{ event?: TimelineEvent; observation?: Observation }>(path)
      .then((r) => {
        if (!cancelled) {
          const target = r.event ?? r.observation;
          if (target?.archive_id !== archive.id) throw new Error('此记录不属于当前档案');
          setFocused(target ?? null);
          if (r.event?.is_read)
            window.dispatchEvent(new CustomEvent('cts-reading-confirmed', { detail: [r.event.id] }));
        }
      })
      .catch((e) => {
        if (!cancelled) setFocusError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [focus?.key, focusRetry, archive.version]);
  useEffect(() => {
    if (focus) {
      setMaterialsOpen(false);
      changeMode('all');
    }
  }, [focus?.key]);
  useEffect(() => {
    if (!focused && !focusError) return;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById('focused-content');
      el?.scrollIntoView({ block: 'start' });
      el?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focused, focusError, focus?.key]);
  async function load(before?: string) {
    const n = ++serial.current;
    setLoading(true);
    setError('');
    try {
      if (mode === 'all') {
        const r = await api<{ events: TimelineEvent[]; next_cursor: string | null }>(
          `/archives/${archive.id}/timeline` + (before ? '?before=' + before : ''),
        );
        if (n !== serial.current) return;
        setEvents((old) => (before ? [...old, ...r.events] : r.events));
        setCursor(r.next_cursor);
      } else {
        const r = await api<{ observations: Observation[]; next_cursor: string | null }>(
          '/observations?' +
            new URLSearchParams({
              archive_id: archive.id,
              deleted: String(mode === 'deleted'),
              ...(before ? { before } : {}),
            }),
        );
        if (n !== serial.current) return;
        setRecords((old) => (before ? [...old, ...r.observations] : r.observations));
        setCursor(r.next_cursor);
      }
      pages.current = before ? pages.current + 1 : 1;
    } catch (e) {
      if (n === serial.current) setError((e as Error).message);
    } finally {
      if (n === serial.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    const stale = () => {
      void load();
      setFocusRetry((n) => n + 1);
    };
    window.addEventListener('cts-reading-stale', stale);
    return () => {
      serial.current++;
      window.removeEventListener('cts-reading-stale', stale);
    };
  }, [archive.id, archive.version, mode]);
  useEffect(() => {
    const panel = document.querySelector('.archive-detail-panel');
    if (!panel) return;
    const save = () => {
      if (!restored.current || materialsOpen) return;
      try {
        sessionStorage.setItem(positionKey, JSON.stringify({ top: panel.scrollTop, pages: pages.current, mode }));
      } catch {}
    };
    panel.addEventListener('scroll', save, { passive: true });
    return () => panel.removeEventListener('scroll', save);
  }, [positionKey, mode, materialsOpen]);
  useEffect(() => {
    if (loading || error || restored.current) return;
    if (cursor && pages.current < initialPosition.current.pages) {
      void load(cursor);
      return;
    }
    restored.current = true;
    requestAnimationFrame(() => {
      const panel = document.querySelector('.archive-detail-panel');
      if (panel) panel.scrollTop = initialPosition.current.top;
    });
  }, [loading, error, cursor, positionKey]);
  function changeMode(next: 'all' | 'observations' | 'deleted') {
    restored.current = true;
    setMode(next);
  }
  async function saved() {
    setEdit(null);
    setNotice('观察已保存');
    onChanged();
  }
  function renderRecord(record: Observation, highlight?: string, pinned = false) {
    return (
      <ObservationCard
        key={record.id}
        pinned={pinned}
        sharePath={
          !record.deleted && !archive.deleted
            ? archivePath(archive) +
              '?archive=' +
              encodeURIComponent(archive.id) +
              '&observation=' +
              encodeURIComponent(record.id)
            : undefined
        }
        record={record}
        highlight={highlight}
        onEdit={() => setEdit(record)}
        onHistory={() => setHistory(record)}
        onState={() => setStateTarget(record)}
      />
    );
  }
  const pinnedId =
    !focus?.content_version && focused ? ('kind' in focused ? focused.observation?.id : focused.id) : null;
  return (
    <>
      {!materialsOpen && (focus?.event_id || focus?.observation_id) && focus && (
        <section className="focused-content" id="focused-content" tabIndex={-1}>
          <button
            className="text-button focus-return"
            onClick={() => {
              window.history.pushState(null, '', archivePath(archive) + '?archive=' + encodeURIComponent(archive.id));
              window.dispatchEvent(new PopStateEvent('popstate'));
              document.querySelector('.detail-scroll')?.scrollTo({ top: 0 });
            }}
          >
            返回档案
          </button>
          <p className="eyebrow">
            {focus.query ? '搜索命中' : focus.observation_id && !focus.content_version ? '观察记录' : '指定更新'} ·{' '}
            {archive.name}
            {archive.closed ? '（已关闭）' : ''}
          </p>
          <PageError error={focusError} retry={() => setFocusRetry((n) => n + 1)} />
          {!focused && !focusError ? (
            <p role="status">正在定位内容…</p>
          ) : (
            focused &&
            ('kind' in focused ? (
              focused.observation ? (
                renderRecord(focused.observation, focus.query, true)
              ) : (
                <EventCard event={focused} expanded />
              )
            ) : (
              renderRecord(focused, focus.query, true)
            ))
          )}
        </section>
      )}
      <TimelineTabs
        id={archive.id}
        value={materialsOpen ? 'materials' : mode}
        onChange={switchPane}
        materialCount={materialCount}
      />
      {(materialsVisited || materialsOpen) && (
        <div
          hidden={!materialsOpen}
          role="tabpanel"
          id={`${archive.id}-materials`}
          aria-labelledby={`${archive.id}-tab-materials`}
        >
          <MaterialsSection actor={actor} archive={archive} onChanged={onChanged} active={materialsOpen} />
        </div>
      )}
      <div hidden={materialsOpen}>
        {mode !== 'deleted' && !archive.deleted && (
          <ObservationComposer
            actor={actor}
            archive={archive}
            onPublished={() => {
              setNotice('观察已发布');
              onChanged();
            }}
          />
        )}
        <div
          className="timeline observation-stream"
          role="tabpanel"
          id={`${archive.id}-timeline`}
          aria-labelledby={`${archive.id}-tab-${mode}`}
          tabIndex={0}
        >
          <PageError error={error} retry={() => void load()} />
          {notice && (
            <p className="form-notice" role="status">
              {notice}
            </p>
          )}
          {mode !== 'all' ? (
            records.filter((r) => r.id !== pinnedId).map((r) => renderRecord(r))
          ) : (
            <ActivityStream
              events={events.filter((e) => e.observation?.id !== pinnedId)}
              renderRecord={(e) => renderRecord(e.observation!)}
              renderEvent={(e) => <EventCard key={e.id} event={e} />}
            />
          )}
          {loading ? (
            <p className="stream-status" role="status">
              正在读取观察与动态…
            </p>
          ) : error ? null : cursor ? (
            <button className="button" onClick={() => void load(cursor)}>
              更早的{mode === 'all' ? '动态' : '观察'}
            </button>
          ) : (
            <p className="stream-status">
              {mode === 'deleted' && !records.length
                ? '没有你可查看的已删除观察。'
                : mode === 'observations' && !records.length
                  ? '还没有观察记录，写下第一条吧。'
                  : '已到历史起点'}
            </p>
          )}
        </div>
      </div>
      {edit && (
        <Modal title="编辑观察" busy={busy} onClose={() => setEdit(null)}>
          <ObservationEdit
            actorId={actor.id}
            key={edit.id + edit.version}
            record={edit}
            busy={busy}
            setBusy={setBusy}
            onSaved={saved}
            onReload={async () =>
              setEdit((await api<{ observation: Observation }>('/observations/' + edit.id)).observation)
            }
          />
        </Modal>
      )}
      {stateTarget && (
        <Modal title={stateTarget.deleted ? '恢复观察' : '删除观察'} busy={busy} onClose={() => setStateTarget(null)}>
          <ObservationState
            key={stateTarget.id + stateTarget.version}
            record={stateTarget}
            busy={busy}
            setBusy={setBusy}
            onSaved={() => {
              setStateTarget(null);
              setNotice(stateTarget.deleted ? '观察已恢复' : '观察已删除，原作者或管理员可在已删除视图恢复');
              onChanged();
            }}
            onReload={async () =>
              setStateTarget((await api<{ observation: Observation }>('/observations/' + stateTarget.id)).observation)
            }
          />
        </Modal>
      )}
      {history && (
        <Modal title="观察版本历史" onClose={() => setHistory(null)}>
          <ObservationVersions record={history} />
        </Modal>
      )}
    </>
  );
}
