import { useRef, useState, type ReactNode } from 'react';
import { Modal, ModalActions } from '../Modal';
import { type CatalogEntry, type CatalogGroup, type CatalogIdentity, type CatalogPerson } from '../../shared/catalog';
import { type CatalogApi, message } from './model';

export function SimpleForm({
  title,
  label,
  submitLabel,
  fields,
  close,
  submit,
}: {
  title: string;
  label: string;
  submitLabel: string;
  fields?: ReactNode;
  close: () => void;
  submit: (form: FormData) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [locked, setLocked] = useState(false);
  return (
    <Modal title={title} onClose={close} busy={busy}>
      <form
        className="resource-editor"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setBusy(true);
          setError('');
          void submit(data)
            .catch((e) => {
              setError(message(e));
              setLocked(!!e.retryOnly);
            })
            .finally(() => setBusy(false));
        }}
      >
        <fieldset disabled={busy || locked}>
          {fields}
          <label>
            {label}
            <textarea name="body" required maxLength={15000} rows={5} />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            {busy ? '提交中…' : locked ? '重试提交' : submitLabel}
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}
export function GroupForm({
  api,
  identity,
  value,
  people,
  close,
  done,
}: {
  api: CatalogApi;
  identity: CatalogIdentity;
  value?: CatalogGroup;
  people: CatalogPerson[];
  close: () => void;
  done: () => void;
}) {
  const id = useRef(crypto.randomUUID());
  return (
    <SimpleForm
      title={value ? '修订工作组' : '登记工作组'}
      label={value ? '修订原因' : '工作组说明'}
      submitLabel={value ? '提交 issue' : '登记'}
      close={close}
      fields={
        <>
          <label>
            组或项目名称
            <input name="name" defaultValue={value?.name} required maxLength={120} />
          </label>
          {value && (
            <label>
              工作组说明
              <textarea name="description" defaultValue={value.description} maxLength={3000} />
            </label>
          )}
          <label>
            维护者
            <select name="maintainers" multiple required defaultValue={value?.maintainer_ids ?? [identity.id]}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </>
      }
      submit={async (form) => {
        const content = {
          name: String(form.get('name')),
          description: String(form.get(value ? 'description' : 'body')),
          maintainer_ids: form.getAll('maintainers').map(String),
        };
        await api.write(
          value ? '/issues' : '/groups',
          value
            ? {
                id: id.current,
                target_type: 'group',
                target_id: value.id,
                base_version: value.version,
                title: '修订 ' + content.name,
                body: String(form.get('body')),
                proposal: content,
              }
            : { id: id.current, content },
        );
        done();
      }}
    />
  );
}
export function GiftForm({
  api,
  entry,
  people,
  identity,
  close,
  done,
}: {
  api: CatalogApi;
  entry: CatalogEntry;
  people: CatalogPerson[];
  identity: CatalogIdentity;
  close: () => void;
  done: (key: string | null) => void;
}) {
  const id = useRef(crypto.randomUUID());
  return (
    <SimpleForm
      title="发放糖果入口"
      label="接收说明"
      submitLabel="建立安排并生成入口"
      close={close}
      fields={
        <>
          <p>{entry.name}</p>
          <label>
            接收对象
            <input name="recipient" required maxLength={120} />
          </label>
          <label>
            接收负责人
            <select name="receiver" required defaultValue={identity.id}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </>
      }
      submit={async (form) => {
        const r = await api.write<{ access_key: string | null }>('/grants', {
          id: id.current,
          entry_id: entry.id,
          recipient_name: String(form.get('recipient')),
          receiver_id: String(form.get('receiver')),
          note: String(form.get('body')),
        });
        done(r.access_key ?? null);
      }}
    />
  );
}
export function GiftLink({ value, close }: { value: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title="糖果入口已生成" onClose={close}>
      <div className="catalog-detail">
        <p>把这个入口交给指定的接收对象。</p>
        <label className="catalog-link">
          访问链接
          <input readOnly value={value} onFocus={(e) => e.target.select()} />
        </label>
        <button
          className="button primary"
          onClick={() =>
            void navigator.clipboard
              .writeText(value)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          {copied ? '已复制' : '复制入口'}
        </button>
      </div>
    </Modal>
  );
}
