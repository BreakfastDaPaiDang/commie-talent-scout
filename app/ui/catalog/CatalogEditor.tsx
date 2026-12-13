import { useEffect, useRef, useState } from 'react';
import { ResourceEditor } from '../ResourceEditor';
import {
  emptyCatalogContent,
  type CatalogContent,
  type CatalogEntry,
  type CatalogGroup,
  type CatalogIdentity,
  type CatalogPerson,
  type CatalogFile,
} from '../../shared/catalog';
import type { ResourceSave } from '../../shared/resources';
import { type Detail } from './model';
import { type CatalogApi, message, contentOf } from './model';

export function CatalogEditor({
  api,
  identity,
  existing,
  kind,
  groups,
  people,
  onGroups,
  onDone,
  close,
}: {
  api: CatalogApi;
  identity: CatalogIdentity;
  existing?: CatalogEntry;
  kind: 'resource' | 'position';
  groups: CatalogGroup[];
  people: CatalogPerson[];
  onGroups: (g: CatalogGroup[]) => void;
  onDone: (id: string) => void;
  close: () => void;
}) {
  const id = useRef(existing?.id ?? crypto.randomUUID()),
    issueId = useRef(crypto.randomUUID()),
    [content, setContent] = useState<CatalogContent>(
      existing
        ? { ...contentOf(existing), owner_id: existing.owner_id ?? identity.id }
        : { ...emptyCatalogContent(), owner_id: identity.id },
    ),
    [title, setTitle] = useState(existing ? '修订 ' + existing.name : ''),
    [reason, setReason] = useState(''),
    [uploading, setUploading] = useState(false),
    [groupName, setGroupName] = useState(''),
    [groupError, setGroupError] = useState(''),
    [groupBusy, setGroupBusy] = useState(false);
  function field<K extends keyof CatalogContent>(key: K, value: CatalogContent[K]) {
    setContent((c) => ({ ...c, [key]: value }));
  }
  async function createGroup() {
    if (!groupName.trim() || groupBusy) return;
    setGroupBusy(true);
    setGroupError('');
    try {
      const data = { name: groupName.trim(), description: '', maintainer_ids: [identity.id] },
        result = await api.write<{ id: string; version: number }>('/groups', {
          id: crypto.randomUUID(),
          content: data,
        });
      onGroups([...groups, { ...result, ...data, updated_at: new Date().toISOString() }]);
      field('group_id', result.id);
      setGroupName('');
    } catch (e) {
      setGroupError(message(e));
    } finally {
      setGroupBusy(false);
    }
  }
  async function save(raw: ResourceSave) {
    const c = {
      ...content,
      name: String(raw.name),
      kind: String(raw.kind),
      purposes: raw.purposes as string[],
      note: String(raw.note),
      active: !!raw.active,
      ...(kind === 'position'
        ? { headcount: raw.capacity as number | null, capacity: null }
        : { capacity: raw.capacity as number | null }),
    };
    if (existing) {
      await api.write('/issues', {
        id: issueId.current,
        target_type: 'entry',
        target_id: existing.id,
        base_version: existing.version,
        title,
        body: reason,
        proposal: c,
      });
      onDone(existing.id);
    } else {
      await api.write('/entries', { id: id.current, record_kind: kind, content: c });
      onDone(id.current);
    }
  }
  const extras = (
    <>
      {existing && (
        <>
          <label>
            修订标题
            <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            修改原因与依据
            <textarea required maxLength={15000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </>
      )}
      <label>
        所属工作组
        <select
          required={kind === 'position'}
          value={content.group_id ?? ''}
          onChange={(e) => field('group_id', e.target.value || null)}
        >
          <option value="">{kind === 'position' ? '请选择工作组' : '未指定'}</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <details className="catalog-inline-group">
        <summary>登记新的工作组</summary>
        <label>
          新工作组名称
          <input value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={120} />
        </label>
        <button
          className="button quiet"
          type="button"
          disabled={groupBusy || !groupName.trim()}
          onClick={() => void createGroup()}
        >
          登记并选择
        </button>
        {groupError && <p role="alert">{groupError}</p>}
      </details>
      <label>
        记录维护者
        <select required value={content.owner_id ?? identity.id} onChange={(e) => field('owner_id', e.target.value)}>
          {people.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        协作维护者
        <select
          multiple
          value={content.collaborator_ids}
          onChange={(e) =>
            field(
              'collaborator_ids',
              [...e.target.selectedOptions].map((o) => o.value),
            )
          }
        >
          {people.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {kind === 'resource' ? (
        <>
          <label>
            提供方
            <input maxLength={1000} value={content.provider} onChange={(e) => field('provider', e.target.value)} />
          </label>
          <label>
            获取条件
            <textarea
              maxLength={4000}
              value={content.conditions}
              onChange={(e) => field('conditions', e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <label>
            能力要求
            <textarea
              maxLength={5000}
              value={content.requirements}
              onChange={(e) => field('requirements', e.target.value)}
            />
          </label>
          <label>
            投入要求
            <input
              required
              maxLength={1000}
              value={content.time_commitment}
              onChange={(e) => field('time_commitment', e.target.value)}
              placeholder="时间与工作安排，未知时注明待协商"
            />
          </label>
          <label>
            可提供的支持
            <textarea
              required
              maxLength={4000}
              value={content.support}
              onChange={(e) => field('support', e.target.value)}
            />
          </label>
        </>
      )}
      <label>
        联系入口
        <input
          required={kind === 'position'}
          maxLength={2000}
          value={content.contact}
          onChange={(e) => field('contact', e.target.value)}
          placeholder="联系人、联系办法或链接"
        />
      </label>
      <FilePicker
        api={api}
        entryId={existing?.id ?? null}
        ids={content.attachment_ids}
        onChange={(ids) => field('attachment_ids', ids)}
        onBusy={setUploading}
      />
      {existing && (
        <label className="resource-check">
          <input type="checkbox" checked={content.deleted} onChange={(e) => field('deleted', e.target.checked)} />
          建议下架并保留历史
        </label>
      )}
    </>
  );
  const value = existing
    ? { ...existing, capacity: kind === 'position' ? existing.headcount : existing.capacity }
    : undefined;
  return (
    <ResourceEditor
      value={value}
      save={save}
      close={close}
      title={existing ? '提出修订' : kind === 'position' ? '发布岗位需求' : '发布资源入口'}
      entityLabel={kind === 'position' ? '岗位' : '资源'}
      capacityLabel={kind === 'position' ? '所需人数' : '可接收人数'}
      submitLabel={existing ? '提交修订 issue' : '发布'}
      extraFields={extras}
      hideDelete
      blocked={uploading || groupBusy}
    />
  );
}

function FilePicker({
  api,
  entryId,
  ids,
  onChange,
  onBusy,
}: {
  api: CatalogApi;
  entryId: string | null;
  ids: string[];
  onChange: (ids: string[]) => void;
  onBusy: (b: boolean) => void;
}) {
  const [files, setFiles] = useState<CatalogFile[]>([]),
    [failed, setFailed] = useState<File[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    if (entryId)
      api
        .read<Detail>('/entries/' + entryId)
        .then((r) => {
          if (current) setFiles(r.files);
        })
        .catch(() => {});
    return () => {
      current = false;
    };
  }, [api, entryId]);
  async function upload(selected: File[]) {
    onBusy(true);
    setError('');
    const bad: File[] = [],
      newFiles: CatalogFile[] = [];
    for (const file of selected) {
      try {
        newFiles.push(await api.upload(file, entryId));
      } catch (e) {
        bad.push(file);
        setError(message(e));
      }
    }
    setFiles((old) => [...old, ...newFiles.filter((n) => !old.some((o) => o.id === n.id))]);
    onChange([...new Set([...ids, ...newFiles.map((f) => f.id)])]);
    setFailed(bad);
    onBusy(false);
  }
  return (
    <div className="catalog-file-editor">
      <label>
        附件
        <input
          type="file"
          multiple
          accept=".pdf,.txt,.md,.docx,.png,.jpg,.jpeg,.webp,.gif"
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            e.target.value = '';
            void upload(list);
          }}
        />
      </label>
      {files
        .filter((f) => ids.includes(f.id))
        .map((f) => (
          <div key={f.id}>
            <a href={api.fileUrl(f.id)} download>
              {f.name}
            </a>
            <button className="text-button" type="button" onClick={() => onChange(ids.filter((id) => id !== f.id))}>
              移除
            </button>
          </div>
        ))}
      {error && <p role="alert">{error}</p>}
      {failed.length > 0 && (
        <button className="button quiet" type="button" onClick={() => void upload(failed)}>
          重试上传
        </button>
      )}
    </div>
  );
}
