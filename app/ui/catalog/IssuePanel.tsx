import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import {
  type CatalogEntry,
  type CatalogGroup,
  type CatalogIssue,
  type CatalogComment,
  type CatalogPerson,
} from '../../shared/catalog';
import { type CatalogApi, message, issueState } from './model';

export function IssuePanel({
  id,
  api,
  people,
  groups,
  close,
  changed,
}: {
  id: string;
  api: CatalogApi;
  people: CatalogPerson[];
  groups: CatalogGroup[];
  close: () => void;
  changed: () => void;
}) {
  const [detail, setDetail] = useState<{
      issue: CatalogIssue;
      target: CatalogEntry | CatalogGroup;
      comments: CatalogComment[];
      can_manage: boolean;
    } | null>(null),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState(''),
    [comment, setComment] = useState('');
  useEffect(() => {
    let current = true;
    api
      .read<NonNullable<typeof detail>>('/issues/' + id)
      .then((r) => {
        if (current) setDetail(r);
      })
      .catch((e) => {
        if (current) setError(message(e));
      });
    return () => {
      current = false;
    };
  }, [id, api, revision]);
  async function resolve(action: 'merge' | 'close') {
    if (!detail || !result.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.write('/issues/resolve', { issue_id: id, expected_version: detail.issue.version, action, result });
      setRevision((v) => v + 1);
      changed();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={detail?.issue.title ?? '修订 issue'} onClose={close} busy={busy}>
      <div className="catalog-detail">
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {detail ? (
          <>
            <p>
              {issueState[detail.issue.state]} · {detail.issue.author_name}
            </p>
            <p className="catalog-prose">{detail.issue.body}</p>
            {detail.issue.proposal && (
              <>
                <h3>建议修改</h3>
                <Comparison before={detail.target} after={detail.issue.proposal} people={people} groups={groups} />
              </>
            )}
            {detail.issue.result && <p className="catalog-prose">处理结果：{detail.issue.result}</p>}
            {detail.comments.map((c) => (
              <article className="catalog-comment" key={c.id}>
                <strong>{c.author_name}</strong>
                <p className="catalog-prose">{c.body}</p>
              </article>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                setError('');
                void api
                  .write('/issues/comment', { issue_id: id, body: comment })
                  .then(() => {
                    setComment('');
                    setRevision((v) => v + 1);
                  })
                  .catch((e) => setError(message(e)))
                  .finally(() => setBusy(false));
              }}
            >
              <label>
                补充讨论
                <textarea required value={comment} onChange={(e) => setComment(e.target.value)} maxLength={10000} />
              </label>
              <button className="button quiet" disabled={busy || !comment.trim()}>
                提交讨论
              </button>
            </form>
            {detail.can_manage && detail.issue.state === 'open' && (
              <div className="catalog-resolution">
                <label>
                  处理依据与结果
                  <textarea required value={result} onChange={(e) => setResult(e.target.value)} maxLength={5000} />
                </label>
                <div className="catalog-actions">
                  {detail.issue.proposal && (
                    <button
                      className="button primary"
                      disabled={busy || !result.trim()}
                      onClick={() => void resolve('merge')}
                    >
                      采纳修改
                    </button>
                  )}
                  <button className="button" disabled={busy || !result.trim()} onClick={() => void resolve('close')}>
                    记录结果并关闭
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <p role="status">读取中…</p>
        )}
      </div>
    </Modal>
  );
}
function Comparison({
  before,
  after,
  people,
  groups,
}: {
  before: CatalogEntry | CatalogGroup;
  after: CatalogIssue['proposal'];
  people: CatalogPerson[];
  groups: CatalogGroup[];
}) {
  const labels: Record<string, string> = {
    name: '名称',
    kind: '类型',
    purposes: '用途',
    capacity: '可接收人数',
    active: '开放使用',
    deleted: '下架',
    note: '说明',
    group_id: '所属组',
    owner_id: '维护者',
    collaborator_ids: '协作维护者',
    provider: '提供方',
    conditions: '获取条件',
    contact: '联系入口',
    requirements: '能力要求',
    time_commitment: '投入要求',
    support: '支持条件',
    headcount: '所需人数',
    attachment_ids: '附件',
    source: '来源',
    description: '工作组说明',
    maintainer_ids: '组维护者',
  };
  function display(key: string, value: unknown): string {
    if (value === null || value === undefined || value === '') return '未填写';
    if (key === 'group_id') return groups.find((g) => g.id === value)?.name ?? '未指定';
    if (key === 'owner_id') return people.find((p) => p.id === value)?.name ?? '待指定';
    if (key === 'collaborator_ids' || key === 'maintainer_ids')
      return (value as string[]).map((id) => people.find((p) => p.id === id)?.name ?? '待核实').join('、') || '无';
    if (key === 'attachment_ids') return `${(value as string[]).length} 个附件`;
    if (Array.isArray(value)) return value.join('、') || '无';
    if (typeof value === 'boolean') return value ? '是' : '否';
    return String(value);
  }
  return (
    <dl className="catalog-diff">
      {Object.entries(after ?? {})
        .filter(
          ([key, value]) =>
            JSON.stringify((before as unknown as Record<string, unknown>)[key]) !== JSON.stringify(value),
        )
        .map(([key, value]) => (
          <div key={key}>
            <dt>{labels[key] ?? key}</dt>
            <dd>
              <span>原：{display(key, (before as unknown as Record<string, unknown>)[key])}</span>
              <strong>改为：{display(key, value)}</strong>
            </dd>
          </div>
        ))}
    </dl>
  );
}
