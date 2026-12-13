import { useEffect, useState } from 'react';
import { TabList } from '../ui/Workspace';
import { api } from './api';
import { Modal, ModalActions } from './Modal';
import { PageError } from './ConnectionPages';
import { TagPicker as TagChooser } from './TagPicker';
import { type Kind, type Definition, type Detail, fullName } from './tags/definitions';
import { DefinitionBindings, DefinitionForm } from './tags/DefinitionForm';
import { DeletionDialog, AvailabilityDialog } from './tags/TagAvailability';
import { MigrationDialog } from './tags/TagMigration';

export function TagFilter({ type, ids, onChange }: { type: Kind; ids: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false),
    [labels, setLabels] = useState<Record<string, Definition>>({}),
    [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      ids
        .filter((id) => !labels[id])
        .map(async (id) => {
          const r = await api<Detail>('/tag-definitions/tag/' + id);
          return r.definition;
        }),
    )
      .then((rows) => {
        if (!cancelled) setLabels((old) => ({ ...old, ...Object.fromEntries(rows.map((r) => [r.id, r])) }));
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [ids.join(',')]);
  return (
    <div className="tag-filter">
      <button type="button" className="button" onClick={() => setOpen(true)}>
        筛选标签{ids.length ? ` · ${ids.length}` : ''}
      </button>
      {open && (
        <Modal title="筛选标签" busy={false} onClose={() => setOpen(false)}>
          <p className="secondary-copy">同类别满足任一项，不同类别需同时满足。</p>
          <div className="selected-tag-filters">
            {ids.map((id) => (
              <button className="button quiet" key={id} onClick={() => onChange(ids.filter((x) => x !== id))}>
                {labels[id] ? fullName(labels[id]) : '已选标签'} ×
              </button>
            ))}
          </div>
          <PageError error={error} />
          <TagChooser
            type={type}
            allowCreate={false}
            includeDisabled
            selectLabel="选择"
            boundIds={ids}
            onSelect={async (id) => {
              if (ids.length >= 30) throw new Error('最多选择 30 个筛选标签');
              onChange([...ids, id]);
            }}
          />
          <ModalActions>
            <button className="button primary" onClick={() => setOpen(false)}>
              查看结果
            </button>
          </ModalActions>
        </Modal>
      )}
    </div>
  );
}
export function TagDefinitionDialog({
  entityType,
  id,
  onClose,
  onChanged,
}: {
  entityType: 'tag' | 'category';
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null),
    [tab, setTab] = useState('definition'),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [operation, setOperation] = useState<'meaning_change' | 'merge' | 'availability' | 'deletion' | null>(null),
    [related, setRelated] = useState<string | null>(null);
  async function load() {
    try {
      setError('');
      setDetail(await api<Detail>(`/tag-definitions/${entityType}/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, [id, entityType, revision]);
  async function history() {
    if (!detail?.next_cursor) return;
    try {
      const r = await api<Detail>(`/tag-definitions/${entityType}/${id}?before=${detail.next_cursor}`);
      setDetail((old) => (old ? { ...old, history: [...old.history, ...r.history], next_cursor: r.next_cursor } : r));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Modal title={detail ? fullName(detail.definition) : '词库详情'} busy={busy} onClose={onClose}>
      <PageError error={error} retry={() => void load()} />
      {!detail ? (
        <p role="status">正在读取词义与影响…</p>
      ) : (
        <>
          <TabList
            id="definition-detail"
            label="词条详情"
            value={tab}
            onChange={(v) => {
              if (!busy) {
                setTab(v);
                setEditing(false);
              }
            }}
            items={[
              { key: 'definition', label: '词义' },
              { key: 'bindings', label: `绑定档案 · ${detail.counts.archives}` },
              { key: 'history', label: '定义历史' },
            ]}
          />
          <div
            className="definition-panel"
            role="tabpanel"
            id="definition-detail-timeline"
            aria-labelledby={`definition-detail-tab-${tab}`}
          >
            {tab === 'definition' &&
              (editing ? (
                <DefinitionForm
                  entityType={entityType}
                  definition={detail.definition}
                  busy={busy}
                  setBusy={setBusy}
                  onSaved={() => {
                    setEditing(false);
                    setRevision((n) => n + 1);
                    onChanged();
                  }}
                />
              ) : (
                <>
                  <p className="tag-description">{detail.definition.description || '暂无类别说明'}</p>
                  <p className="secondary-copy">
                    {detail.counts.open} 个开启档案 · {detail.counts.closed} 个关闭档案
                    {detail.definition.deleted || detail.definition.category_deleted
                      ? ' · 已删除'
                      : !detail.definition.enabled
                        ? ' · 已停用'
                        : ''}
                  </p>
                  {detail.definition.merged_into && (
                    <button className="button quiet" onClick={() => setRelated(detail.definition.merged_into!)}>
                      查看合并去向
                    </button>
                  )}
                  {!detail.definition.deleted && !detail.definition.category_deleted && (
                    <div className="definition-actions">
                      <button className="button" onClick={() => setEditing(true)}>
                        更名或澄清词义
                      </button>
                      {entityType === 'tag' && (
                        <button className="button quiet" onClick={() => setOperation('meaning_change')}>
                          迁移到新词义
                        </button>
                      )}
                    </div>
                  )}
                  {detail.can_administer && (
                    <details className="definition-admin">
                      <summary>管理员操作</summary>
                      {entityType === 'tag' && !detail.definition.deleted && !detail.definition.category_deleted && (
                        <button className="button" onClick={() => setOperation('merge')}>
                          合并重复标签
                        </button>
                      )}
                      {!detail.definition.deleted && !detail.definition.category_deleted && (
                        <button className="button quiet" onClick={() => setOperation('availability')}>
                          {detail.definition.enabled ? '停用' : '恢复'}
                          {entityType === 'tag' ? '词条' : '类别'}
                        </button>
                      )}
                      <button className="button danger-text" onClick={() => setOperation('deletion')}>
                        {detail.definition.deleted ? '恢复已删除' : '删除'}
                        {entityType === 'tag' ? '词条' : '类别'}
                      </button>
                    </details>
                  )}
                </>
              ))}
            {tab === 'bindings' && <DefinitionBindings key={revision} entityType={entityType} id={id} />}
            {tab === 'history' && (
              <div className="definition-history">
                {detail.history.map((h) => (
                  <article key={h.version}>
                    <small>
                      版本 {h.version} · {h.actor_name} ·{' '}
                      {new Date(h.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
                    </small>
                    <h3>{fullName(h.definition)}</h3>
                    <p>{h.definition.description}</p>
                    {h.definition.reason && <p className="secondary-copy">{h.definition.reason}</p>}
                  </article>
                ))}
                {detail.next_cursor && (
                  <button className="button" onClick={() => void history()}>
                    读取更早定义
                  </button>
                )}
              </div>
            )}
          </div>
          {operation === 'deletion' && (
            <DeletionDialog
              entityType={entityType}
              definition={detail.definition}
              onClose={() => setOperation(null)}
              onSaved={() => {
                onChanged();
                onClose();
              }}
            />
          )}
          {operation === 'availability' && (
            <AvailabilityDialog
              entityType={entityType}
              definition={detail.definition}
              onClose={() => setOperation(null)}
              onSaved={() => {
                setOperation(null);
                setRevision((n) => n + 1);
                onChanged();
              }}
            />
          )}
          {(operation === 'meaning_change' || operation === 'merge') && (
            <MigrationDialog
              mode={operation}
              source={detail.definition}
              onClose={() => setOperation(null)}
              onSaved={() => {
                setOperation(null);
                setRevision((n) => n + 1);
                onChanged();
              }}
            />
          )}
        </>
      )}
      {related && (
        <TagDefinitionDialog entityType="tag" id={related} onClose={() => setRelated(null)} onChanged={onChanged} />
      )}
    </Modal>
  );
}
