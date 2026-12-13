import { ResourceEditor } from './ResourceEditor';
import React, { useRef, useState } from 'react';
import type { WhiteResource, OverviewSave } from '../shared/work-overview';
import { Modal, ModalActions } from './Modal';
import { experienceTypes, type OverviewResource, type OverviewGap, type ExperienceType } from '../shared/work-overview';

export type Editing = { entity: 'gap'; value?: OverviewGap };

export function OverviewEditor({
  editing,
  save,
  close,
}: {
  editing: Editing;
  save: (v: OverviewSave) => Promise<void>;
  close: () => void;
}) {
  const g = editing.value,
    id = useRef(g?.id ?? crypto.randomUUID());
  const [purpose, setPurpose] = useState<ExperienceType>(g?.purpose ?? 'contact'),
    [work, setWork] = useState(g?.work ?? ''),
    [missing, setMissing] = useState(g?.missing ?? ''),
    [resolved, setResolved] = useState(g?.resolved ?? false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await save({
        entity: 'gap',
        id: id.current,
        expected_version: g?.version ?? 0,
        purpose,
        work,
        missing,
        resolved,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="记录阶段缺口" onClose={close} busy={busy}>
      <form className="wo-editor" onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            对应经历类型
            <select value={purpose} onChange={(e) => setPurpose(e.target.value as ExperienceType)}>
              {experienceTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            为了完成什么工作
            <input required maxLength={1000} value={work} onChange={(e) => setWork(e.target.value)} />
          </label>
          <label>
            目前缺什么
            <textarea required maxLength={1000} rows={4} value={missing} onChange={(e) => setMissing(e.target.value)} />
          </label>
          <label className="wo-check">
            <input type="checkbox" checked={resolved} onChange={(e) => setResolved(e.target.checked)} />
            已经补齐
          </label>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            {busy ? '保存中…' : '保存'}
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}

export function WhiteResourceEditor({
  source,
  resources,
  save,
  close,
}: {
  source: { observation_id: string; value?: WhiteResource };
  resources: OverviewResource[];
  save: (v: OverviewSave) => Promise<unknown>;
  close: () => void;
}) {
  const v = source.value,
    id = useRef(v?.id ?? crypto.randomUUID()),
    [resourceId, setResourceId] = useState(v?.resource_id ?? ''),
    [capacity, setCapacity] = useState(v?.capacity?.toString() ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [newResource, setNewResource] = useState(false);
  async function submit(removed = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await save({
        entity: 'white_resource',
        id: id.current,
        expected_version: v?.version ?? 0,
        observation_id: source.observation_id,
        resource_id: resourceId || null,
        capacity: capacity === '' ? null : Number(capacity),
        removed,
      });
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (newResource)
    return (
      <ResourceEditor
        save={async (input) => {
          await save(input);
          setResourceId(input.id);
          setNewResource(false);
        }}
        close={() => setNewResource(false)}
      />
    );
  return (
    <Modal title={v ? '补齐资源' : '登记白色资源'} onClose={close} busy={busy}>
      <form
        className="wo-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={busy}>
          {v && (
            <>
              <label>
                关联资源
                <select aria-label="关联资源" value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
                  <option value="">暂未补齐</option>
                  {resources
                    .filter((r) => (r.active && !r.deleted) || r.id === resourceId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.deleted ? '（已删除）' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <button type="button" className="text-button" onClick={() => setNewResource(true)}>
                ＋ 新建资源
              </button>
            </>
          )}
          {!resourceId && (
            <label>
              可接收人数
              <input
                type="number"
                min="0"
                max="100000"
                step="1"
                placeholder="未填写"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </label>
          )}
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            {busy ? '保存中…' : v ? '保存' : '登记'}
          </button>
        </ModalActions>
        {v && !v.removed && (
          <button
            type="button"
            className="text-button wo-white-remove"
            disabled={busy}
            onClick={() => void submit(true)}
          >
            撤下此项登记
          </button>
        )}
      </form>
    </Modal>
  );
}
