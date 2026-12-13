import { TagDefinitionFields } from '../../ui/TagCatalog';
import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ModalActions } from '../Modal';
import { PageError } from '../ConnectionPages';
import { TagChip } from '../../ui/TagCatalog';
import { TagEvidence } from '../TagEvidence';
import type { TagBinding } from '../../shared/tags';
import { type Definition, type Impact, fields } from './definitions';

export function DefinitionBindings({ entityType, id }: { entityType: 'tag' | 'category'; id: string }) {
  type Bound = { id: string; name: string; closed: boolean; url: string; tags: TagBinding[] };
  const [group, setGroup] = useState('open'),
    [rows, setRows] = useState<Bound[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    serial = useRef(0);
  async function load(before?: string) {
    const n = ++serial.current;
    setLoading(true);
    try {
      const r = await api<{ archives: Bound[]; next_cursor: string | null }>(
        `/tag-bindings/${entityType}/${id}?` + new URLSearchParams({ closed: group, ...(before ? { before } : {}) }),
      );
      if (n === serial.current) {
        setRows((old) => (before ? [...old, ...r.archives] : r.archives));
        setCursor(r.next_cursor);
        setError('');
      }
    } catch (e) {
      if (n === serial.current) setError((e as Error).message);
    } finally {
      if (n === serial.current) setLoading(false);
    }
  }
  useEffect(() => {
    setRows([]);
    void load();
    return () => {
      serial.current++;
    };
  }, [group, id]);
  return (
    <div className="definition-bindings">
      <label>
        档案范围
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="open">开启中</option>
          <option value="closed">已关闭</option>
          <option value="all">全部</option>
        </select>
      </label>
      <PageError error={error} retry={() => void load()} />
      {rows.map((a) => (
        <article key={a.id}>
          <a href={a.url}>{a.name} ↗</a>
          {a.closed && <small>已关闭 · 保留当时词义</small>}
          {a.tags.map((tag) => (
            <details key={tag.tag_id}>
              <summary>
                <TagChip tag={tag} /> 查看依据
              </summary>
              <TagEvidence items={tag.evidence} />
            </details>
          ))}
        </article>
      ))}
      {loading ? (
        <p role="status">正在读取绑定…</p>
      ) : cursor ? (
        <button className="button" onClick={() => void load(cursor)}>
          更多绑定档案
        </button>
      ) : (
        !rows.length && <p className="secondary-copy">此范围内没有可见绑定。</p>
      )}
    </div>
  );
}
export function DefinitionForm({
  entityType,
  definition: d,
  busy,
  setBusy,
  onSaved,
}: {
  entityType: 'tag' | 'category';
  definition: Definition;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(d.name),
    [description, setDescription] = useState(d.description),
    [category, setCategory] = useState(d.category_id ?? ''),
    [color, setColor] = useState(d.color),
    [reason, setReason] = useState(''),
    [categories, setCategories] = useState<Definition[]>(
      d.category_id ? [{ ...d, id: d.category_id, name: d.category_name ?? '当前类别' }] : [],
    ),
    [error, setError] = useState(''),
    [preview, setPreview] = useState<Impact | null>(null),
    request = useRef<string | null>(null);
  useEffect(() => {
    if (entityType === 'tag')
      api<{ categories: Definition[] }>('/tag-categories?type=' + d.type)
        .then((r) => setCategories(r.categories))
        .catch((e) => setError(e.message));
  }, [d.type, entityType]);
  const change = {
    entity_type: entityType,
    id: d.id,
    name,
    description,
    reason,
    ...(entityType === 'tag' ? { category_id: category } : { color }),
  };
  async function inspect(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      setPreview(await api<Impact>('/tag-definitions/preview', change));
      request.current = crypto.randomUUID();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      await api('/tag-definitions/apply', { preview_id: preview.preview_id, request_id: request.current });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (preview)
    return (
      <div className="definition-impact">
        <h3>修改影响</h3>
        {preview.diff.length ? (
          <dl>
            {preview.diff.map((diff) => (
              <React.Fragment key={diff.field}>
                <dt>{fields[diff.field]}</dt>
                <dd>
                  <del>{diff.field === 'category_id' ? d.category_name : String(diff.before)}</del>
                  <span> → </span>
                  <strong>
                    {diff.field === 'category_id'
                      ? categories.find((c) => c.id === diff.after)?.name
                      : String(diff.after)}
                  </strong>
                </dd>
              </React.Fragment>
            ))}
          </dl>
        ) : (
          <p>定义没有变化。</p>
        )}
        <p>
          {preview.counts.open} 个开启档案将采用新定义。{preview.counts.closed} 个关闭档案保留原文。
        </p>
        <PageError error={error} retry={() => void inspect()} retryLabel="重新预览当前影响" />
        <ModalActions>
          <button className="button" disabled={busy} onClick={() => setPreview(null)}>
            返回修改
          </button>
          <button className="button primary" disabled={busy} onClick={() => void save()}>
            {busy ? '正在保存…' : '确认保存定义'}
          </button>
        </ModalActions>
      </div>
    );
  return (
    <form className="manage-form definition-form" onSubmit={inspect}>
      <p className="secondary-copy">在这里补充原意。若含义改变，请新建词条，再选择要迁移的档案。</p>
      <TagDefinitionFields
        name={name}
        onName={setName}
        description={description}
        onDescription={setDescription}
        busy={busy}
        nameLabel="名称"
        nameLimit={entityType === 'tag' ? 40 : 24}
        descriptionRequired={entityType === 'tag'}
        placeholder=""
      />
      {entityType === 'tag' ? (
        <label>
          类别
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories
              .filter((c) => c.enabled || c.id === d.category_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
      ) : (
        <label>
          类别颜色
          <select value={color} onChange={(e) => setColor(e.target.value)}>
            {Object.entries({
              sage: '浅绿',
              blue: '浅蓝',
              sand: '沙色',
              lavender: '浅紫',
              slate: '灰蓝',
              peach: '桃色',
              teal: '青绿',
            }).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        修改原因
        <input required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <PageError error={error} />
      <ModalActions>
        <button className="button primary" disabled={busy}>
          {busy ? '正在核对影响…' : '查看修改影响'}
        </button>
      </ModalActions>
    </form>
  );
}
