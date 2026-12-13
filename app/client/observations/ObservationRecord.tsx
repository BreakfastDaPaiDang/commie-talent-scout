import { ObservationRecognition } from '../PersonnelRecognition';
import { ObservationFrame, RecordBody } from '../../ui/Workspace';
import { ReadBoundary, Highlight } from '../Reading';
import { pasteImages, ImagePicker, ImageGallery, type AttachmentInfo } from '../Images';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { ModalActions } from '../Modal';
import { Avatar } from '../Avatar';
import { PageError } from '../ConnectionPages';
import type { Observation } from '../../shared/observations';
import { time } from './time';

export function ObservationCard({
  record,
  onEdit,
  onHistory,
  onState,
  highlight,
  sharePath,
  pinned = false,
}: {
  sharePath?: string;
  pinned?: boolean;
  highlight?: string;
  record: Observation;
  onEdit: () => void;
  onHistory: () => void;
  onState: () => void;
}) {
  return (
    <ObservationFrame
      sharePath={sharePath}
      id={(pinned ? 'focused-observation-' : 'observation-') + record.id}
      avatar={<Avatar name={record.author_name} src={record.author_avatar_url} size="tiny" />}
      author={record.author_name}
      time={time(record.created_at)}
      edited={record.content_version > 1 ? '已编辑 ' + time(record.updated_at) : undefined}
      onHistory={onHistory}
      historyLabel={`查看${record.author_name}记录的历史`}
      deleted={record.deleted}
      footer={
        <>
          <ObservationRecognition observation={record} />
          {record.editable && <button onClick={onEdit}>编辑</button>}
          {(record.deletable || record.restorable) && (
            <button onClick={onState}>{record.deleted ? '恢复记录' : '删除'}</button>
          )}
        </>
      }
    >
      {record.deleted && (
        <p className="form-notice">
          已由 {record.deleted_by_name ?? '成员'} 于 {record.deleted_at ? time(record.deleted_at) : '未知时间'}{' '}
          删除。正文与图片仅原作者及管理员可见。{!record.restorable && '所属档案当前只读，暂不可恢复。'}
        </p>
      )}
      {record.occurred_at && <p className="observation-occurred">观察发生于 {time(record.occurred_at)}</p>}
      <RecordBody
        body={record.body}
        className="observation-body reading-content"
        boundary={<ReadBoundary reading={record.reading} imageOnly={!record.body.trim()} />}
        renderText={(line) => <Highlight text={line} query={highlight} />}
      />
      <ImageGallery images={record.attachments} />
    </ObservationFrame>
  );
}

export function ObservationEdit({
  actorId,
  record,
  busy,
  setBusy,
  onSaved,
  onReload,
}: {
  actorId: string;
  record: Observation;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onSaved: () => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [attachments, setAttachments] = useState(record.attachments),
    [pending, setPending] = useState(false),
    [body, setBody] = useState(record.body),
    [requestId] = useState(() => crypto.randomUUID()),
    [error, setError] = useState('');
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/observations/update', {
        id: record.id,
        expected_version: record.version,
        body,
        attachment_ids: attachments.map((i) => i.id),
        occurred_at: record.occurred_at,
        request_id: requestId,
      });
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="manage-form observation-edit-form"
      onSubmit={save}
      onPaste={(e) => {
        if (!busy)
          setError(
            pasteImages(
              e,
              actorId + ':edit:' + record.id,
              { purpose: 'observation', archive_id: record.archive_id },
              attachments.length,
            ),
          );
      }}
    >
      <label>
        观察正文
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={100000} rows={13} disabled={busy} />
      </label>
      <ImagePicker
        queueKey={actorId + ':edit:' + record.id}
        target={{ purpose: 'observation', archive_id: record.archive_id }}
        value={attachments}
        onChange={setAttachments}
        onPending={setPending}
        disabled={busy}
      />
      <PageError
        error={error}
        retry={() => void onReload().catch((e) => setError(e.message))}
        retryLabel="重新读取并替换表单"
      />
      <ModalActions>
        <button className="button primary" disabled={busy || pending || (!body.trim() && !attachments.length)}>
          {busy ? '正在保存…' : '保存新版本'}
        </button>
      </ModalActions>
    </form>
  );
}
export function ObservationVersions({ record }: { record: Observation }) {
  const [versions, setVersions] = useState<
      {
        attachments: AttachmentInfo[];
        version: number;
        body: string;
        occurred_at: string | null;
        editor_name: string;
        created_at: string;
      }[]
    >([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  async function load(before?: string) {
    setLoading(true);
    setError('');
    try {
      const r = await api<{ versions: typeof versions; next_cursor: string | null }>(
        `/observations/${record.id}/versions` + (before ? '?before=' + before : ''),
      );
      setVersions((old) => (before ? [...old, ...r.versions] : r.versions));
      setCursor(r.next_cursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [record.id]);
  return (
    <div className="observation-versions">
      <p>原作者：{record.author_name} · 旧版本保留当时的正文、图片与发生时间。</p>
      <PageError error={error} retry={() => void load()} />
      {versions.map((v) => (
        <article key={v.version}>
          <h3>版本 {v.version}</h3>
          <p>
            {v.editor_name} · {time(v.created_at)}
          </p>
          {v.occurred_at && <p>观察发生于 {time(v.occurred_at)}</p>}
          <div className="observation-body">{v.body}</div>
          <ImageGallery images={v.attachments} />
        </article>
      ))}
      {loading ? (
        <p role="status">正在读取旧版本…</p>
      ) : cursor ? (
        <button className="button" onClick={() => void load(cursor)}>
          更早的版本
        </button>
      ) : (
        <p>已到第一个版本</p>
      )}
    </div>
  );
}

export function ObservationState({
  record,
  busy,
  setBusy,
  onSaved,
  onReload,
}: {
  record: Observation;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onSaved: () => void;
  onReload: () => Promise<void>;
}) {
  const [requestId] = useState(() => crypto.randomUUID()),
    [error, setError] = useState('');
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/observations/' + (record.deleted ? 'restore' : 'delete'), {
        id: record.id,
        expected_version: record.version,
        request_id: requestId,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="manage-form" onSubmit={save}>
      <p>
        原作者：{record.author_name} · 提交于 {time(record.created_at)}
      </p>
      <p>
        {record.deleted
          ? '恢复后，其他成员可再次查看这条观察及其历史版本和图片。'
          : '删除后，其他成员将无法读取正文、历史版本和图片。原作者或管理员可在已删除视图恢复。'}
      </p>
      <PageError
        error={error}
        retry={() => void onReload().catch((e) => setError(e.message))}
        retryLabel="重新读取当前状态"
      />
      <ModalActions>
        <button className="button primary" disabled={busy || !(record.deletable || record.restorable)}>
          {busy ? '正在处理…' : record.deleted ? '确认恢复' : '确认删除'}
        </button>
      </ModalActions>
    </form>
  );
}
