import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Modal, ModalActions } from '../Modal';
import { PageError } from '../ConnectionPages';
import { TagEvidence } from '../TagEvidence';
import { TagPicker as TagChooser } from '../TagPicker';
import type { TagBinding } from '../../shared/tags';
import { type Definition, type Detail, fullName } from './definitions';

export function MigrationDialog({
  mode,
  source,
  onClose,
  onSaved,
}: {
  mode: 'meaning_change' | 'merge';
  source: Definition;
  onClose: () => void;
  onSaved: () => void;
}) {
  type Bound = { id: string; name: string; version: number; tags: TagBinding[] };
  type Preview = {
    preview_id: string;
    selected: { archive_id: string; name: string; target_already_bound: boolean; evidence_count: number }[];
    remaining_open: number;
    preserved_closed: number;
    notice: string;
  };
  const [target, setTarget] = useState<Definition | null>(null),
    [rows, setRows] = useState<Bound[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<Record<string, string>>({}),
    [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState<Preview | null>(null),
    [completed, setCompleted] = useState<{
      completed: unknown[];
      remaining_open: number;
      preserved_closed: number;
    } | null>(null),
    request = useRef<string | null>(null);
  async function load(before?: string) {
    setLoading(true);
    setError('');
    try {
      const r = await api<{ archives: Bound[]; next_cursor: string | null }>(
        `/tag-bindings/tag/${source.id}?closed=open` + (before ? '&before=' + before : ''),
      );
      setRows((old) => (before ? [...old, ...r.archives] : r.archives));
      setCursor(r.next_cursor);
      if (!before)
        setSelected((old) =>
          Object.fromEntries(Object.entries(old).filter(([id]) => r.archives.some((a) => a.id === id))),
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [source.id]);
  async function choose(id: string) {
    const r = await api<Detail>('/tag-definitions/tag/' + id);
    setTarget(r.definition);
  }
  async function inspect(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setPreview(
        await api<Preview>('/tag-migration/preview', {
          mode,
          from_tag_id: source.id,
          to_tag_id: target!.id,
          reason,
          archives: rows
            .filter((a) => Object.hasOwn(selected, a.id))
            .map((a) => ({
              archive_id: a.id,
              expected_version: a.version,
              ...(mode === 'meaning_change'
                ? { evidence: [{ kind: 'member_instruction', note: selected[a.id] }] }
                : {}),
            })),
        }),
      );
      request.current = crypto.randomUUID();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError('');
    try {
      setCompleted(await api('/tag-migration/apply', { preview_id: preview!.preview_id, request_id: request.current }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const title = mode === 'merge' ? '合并重复标签' : '迁移到新词义';
  return (
    <Modal title={title} busy={busy} onClose={completed ? onSaved : onClose}>
      {completed ? (
        <div className="definition-impact">
          <h3>本批已完成</h3>
          <p>
            已迁移 {completed.completed.length} 个档案。尚有 {completed.remaining_open} 个开启档案保留来源绑定，
            {completed.preserved_closed} 个关闭档案保留快照。
          </p>
          <ModalActions>
            <button className="button primary" onClick={onSaved}>
              完成
            </button>
          </ModalActions>
        </div>
      ) : !target ? (
        <>
          <p className="secondary-copy">
            来源：{fullName(source)}。{mode === 'merge' ? '选择要保留的同义标签。' : '选择或新建准确表达新特征的标签。'}
          </p>
          <TagChooser
            type={source.type}
            boundIds={[source.id]}
            allowCreate={mode === 'meaning_change'}
            selectLabel="选择"
            onSelect={choose}
          />
        </>
      ) : preview ? (
        <div className="definition-impact">
          <h3>
            {fullName(source)} → {fullName(target)}
          </h3>
          <p>{preview.notice}</p>
          <ul>
            {preview.selected.map((a) => (
              <li key={a.archive_id}>
                {a.name}
                {a.target_already_bound ? ' · 目标已绑定，合并依据' : ''} · {a.evidence_count} 条依据
              </li>
            ))}
          </ul>
          <p>
            {preview.remaining_open} 个未选开启档案、{preview.preserved_closed} 个关闭档案保留来源绑定。
          </p>
          <PageError
            error={error}
            retry={() => {
              setPreview(null);
              void load();
            }}
            retryLabel="重新读取绑定后预览"
          />
          <ModalActions>
            <button className="button" disabled={busy} onClick={() => setPreview(null)}>
              返回选择
            </button>
            <button className="button primary" disabled={busy} onClick={() => void save()}>
              {busy ? '正在提交…' : '确认本批迁移'}
            </button>
          </ModalActions>
        </div>
      ) : (
        <form className="manage-form migration-form" onSubmit={inspect}>
          <div className="migration-target">
            <strong>{fullName(target)}</strong>
            <p>{target.description}</p>
            <button type="button" className="button quiet" onClick={() => setTarget(null)}>
              重新选择目标
            </button>
          </div>
          <p className="secondary-copy">
            选择本批开启档案（最多 10 个）。
            {mode === 'meaning_change' ? '逐项填写支持新词义的依据。' : '目标已绑定时合并依据，保留目标重点。'}
          </p>
          <div className="migration-archives">
            {rows.map((a) => (
              <fieldset key={a.id}>
                <label className="migration-choice">
                  <input
                    type="checkbox"
                    checked={Object.hasOwn(selected, a.id)}
                    disabled={!Object.hasOwn(selected, a.id) && Object.keys(selected).length >= 10}
                    onChange={(e) =>
                      setSelected((old) => {
                        const next = { ...old };
                        if (e.target.checked) next[a.id] = '';
                        else delete next[a.id];
                        return next;
                      })
                    }
                  />
                  {a.name}
                </label>
                <details>
                  <summary>查看原依据</summary>
                  {a.tags.map((tag) => (
                    <TagEvidence key={tag.tag_id} items={tag.evidence} />
                  ))}
                </details>
                {mode === 'meaning_change' && Object.hasOwn(selected, a.id) && (
                  <label>
                    支持新词义的依据
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={selected[a.id]}
                      onChange={(e) => setSelected((old) => ({ ...old, [a.id]: e.target.value }))}
                    />
                  </label>
                )}
              </fieldset>
            ))}
          </div>
          {loading ? (
            <p role="status">正在读取绑定…</p>
          ) : cursor ? (
            <button type="button" className="button" onClick={() => void load(cursor)}>
              更多开启档案
            </button>
          ) : (
            !rows.length && <p className="secondary-copy">没有可见的开启绑定。</p>
          )}
          <label>
            迁移原因
            <input required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <PageError error={error} retry={() => void load()} retryLabel="重新读取绑定" />
          <ModalActions>
            <button
              className="button primary"
              disabled={busy || loading || (mode === 'meaning_change' && !Object.keys(selected).length)}
            >
              {busy ? '正在核对影响…' : '查看迁移影响'}
            </button>
          </ModalActions>
        </form>
      )}
    </Modal>
  );
}
