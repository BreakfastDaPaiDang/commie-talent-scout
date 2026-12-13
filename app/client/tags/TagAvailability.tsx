import { TagDeletionForm } from '../../ui/TagDeletionForm';
import { useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Modal, ModalActions } from '../Modal';
import { PageError } from '../ConnectionPages';
import { type Definition, type Counts, fullName } from './definitions';

export function DeletionDialog({
  entityType,
  definition: d,
  onClose,
  onSaved,
}: {
  entityType: 'tag' | 'category';
  definition: Definition;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState<{ preview_id: string; counts: Counts; notice: string; child_tags: number } | null>(
      null,
    ),
    request = useRef<string | null>(null);
  async function inspect(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      setPreview(
        await api('/tag-deletion/preview', { entity_type: entityType, id: d.id, deleted: !d.deleted, reason }),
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
      await api('/tag-deletion/apply', { preview_id: preview!.preview_id, request_id: request.current });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={(d.deleted ? '恢复' : '删除') + fullName(d)} busy={busy} onClose={onClose}>
      <TagDeletionForm
        deleted={!!d.deleted}
        reason={reason}
        onReason={setReason}
        busy={busy}
        preview={preview}
        onInspect={inspect}
        onBack={() => setPreview(null)}
        onSave={() => void save()}
        error={<PageError error={error} retry={() => void inspect()} retryLabel="重新预览当前影响" />}
      />
    </Modal>
  );
}
export function AvailabilityDialog({
  entityType,
  definition: d,
  onClose,
  onSaved,
}: {
  entityType: 'tag' | 'category';
  definition: Definition;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState<{ preview_id: string; counts: Counts; notice: string } | null>(null),
    request = useRef<string | null>(null),
    verb = d.enabled ? '停用' : '恢复';
  async function inspect(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      setPreview(
        await api('/tag-availability/preview', { entity_type: entityType, id: d.id, enabled: !d.enabled, reason }),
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
      await api('/tag-availability/apply', { preview_id: preview!.preview_id, request_id: request.current });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={verb + fullName(d)} busy={busy} onClose={onClose}>
      {preview ? (
        <div className="definition-impact">
          <p>{preview.notice}</p>
          <p>
            当前涉及 {preview.counts.open} 个开启档案、{preview.counts.closed} 个关闭档案，已有绑定均保留。
          </p>
          <PageError error={error} retry={() => void inspect()} retryLabel="重新预览当前影响" />
          <ModalActions>
            <button className="button" disabled={busy} onClick={() => setPreview(null)}>
              返回修改
            </button>
            <button className="button primary" disabled={busy} onClick={() => void save()}>
              {busy ? '正在保存…' : '确认' + verb}
            </button>
          </ModalActions>
        </div>
      ) : (
        <form className="manage-form" onSubmit={inspect}>
          <label>
            {verb}原因
            <textarea required rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <PageError error={error} />
          <ModalActions>
            <button className="button primary" disabled={busy}>
              {busy ? '正在核对影响…' : '查看修改影响'}
            </button>
          </ModalActions>
        </form>
      )}
    </Modal>
  );
}
