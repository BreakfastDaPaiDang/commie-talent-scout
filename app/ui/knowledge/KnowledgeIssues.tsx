import { useEffect, useState } from 'react';
import { Modal, ModalActions } from '../Modal';
import { Discussion } from '../KnowledgeComments';
import type { KnowledgeApi, KnowledgeIssue, KnowledgeMerge } from '../../shared/knowledge';

export function KnowledgeIssues({
  api,
  writable,
  revision,
  onChanged,
  selectedId,
}: {
  api: KnowledgeApi;
  writable: boolean;
  revision: number;
  onChanged: () => void;
  selectedId?: string | null;
}) {
  const [issues, setIssues] = useState<KnowledgeIssue[]>([]),
    [next, setNext] = useState<number | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [newIssue, setNew] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [conclusion, setConclusion] = useState(false),
    [merges, setMerges] = useState<KnowledgeMerge[]>([]);
  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([
      api.read<{ issues: KnowledgeIssue[]; next_offset: number | null }>('/issues'),
      api.read<{ merges: KnowledgeMerge[] }>('/merges'),
    ])
      .then(([r, m]) => {
        if (active) {
          setIssues(r.issues);
          setNext(r.next_offset);
          setMerges(m.merges);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, revision]);
  useEffect(() => {
    if (selectedId) {
      setSelected(selectedId);
      api
        .read<{ issue: KnowledgeIssue }>('/issues/' + selectedId)
        .then((r) => setIssues((old) => [r.issue, ...old.filter((i) => i.id !== selectedId)]))
        .catch((e) => setError(e.message));
    }
  }, [api, selectedId]);
  const issue = issues.find((i) => i.id === selected);
  return (
    <section className="kb-issues">
      <header className="kb-section-head">
        <h1>议题</h1>
        {writable && (
          <button className="button primary" onClick={() => setNew(true)}>
            ＋ 新议题
          </button>
        )}
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {issue ? (
        <>
          <button className="text-button" onClick={() => setSelected(null)}>
            ← 全部议题
          </button>
          <h2>
            #{issue.number} {issue.title}
          </h2>
          <p className="kb-muted">
            {issue.author_name} · {issue.state === 'open' ? '讨论中' : '已关闭'}
          </p>
          <IssueSource issue={issue} />
          <p className="kb-prose">{issue.body}</p>
          {issue.resolution && (
            <div className="kb-notice">
              <strong>结论</strong>
              <p>{issue.resolution}</p>
            </div>
          )}
          {writable && (
            <button className="button" onClick={() => setConclusion(true)}>
              {issue.state === 'open' ? '记录结论' : '重新开启'}
            </button>
          )}
          <Discussion api={api} target={{ issue_id: issue.id }} writable={writable} title="讨论" />
        </>
      ) : (
        <>
          {issues.map((i) => (
            <button key={i.id} className="kb-issue-row" onClick={() => setSelected(i.id)}>
              <span>#{i.number}</span>
              <strong>{i.title}</strong>
              <small>{i.state === 'open' ? '讨论中' : '已关闭'}</small>
            </button>
          ))}
          {!issues.length && <p className="kb-muted">还没有议题</p>}
          {next !== null && (
            <button
              className="button"
              onClick={async () => {
                try {
                  const r = await api.read<{ issues: KnowledgeIssue[]; next_offset: number | null }>(
                    '/issues?offset=' + next,
                  );
                  setIssues((old) => [...old, ...r.issues]);
                  setNext(r.next_offset);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              加载更多
            </button>
          )}
        </>
      )}
      {newIssue && (
        <Modal title="新议题" onClose={() => setNew(false)} busy={busy}>
          <form
            className="kb-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError('');
              try {
                const r = await api.write<{ id: string }>('/issues', { title: f.get('title'), body: f.get('body') });
                setNew(false);
                setSelected(r.id);
                onChanged();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              标题
              <input name="title" required maxLength={200} />
            </label>
            <label>
              问题与依据
              <textarea name="body" rows={8} required maxLength={12000} />
            </label>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <ModalActions>
              <button className="button primary" disabled={busy}>
                提交议题
              </button>
            </ModalActions>
          </form>
        </Modal>
      )}
      {conclusion && issue && (
        <Modal
          title={issue.state === 'open' ? '记录议题结论' : '重新开启议题'}
          onClose={() => setConclusion(false)}
          busy={busy}
        >
          <form
            className="kb-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError('');
              try {
                await api.write('/issues/state', {
                  id: issue.id,
                  expected_version: issue.version,
                  state: issue.state === 'open' ? 'closed' : 'open',
                  resolution: String(f.get('resolution') ?? ''),
                  ...(f.get('merge') ? { selected_merge_id: f.get('merge') } : {}),
                });
                setConclusion(false);
                onChanged();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              结论或说明
              <textarea name="resolution" rows={5} required={issue.state === 'open'} maxLength={4000} />
            </label>
            {issue.state === 'open' &&
              merges.some(
                (m) =>
                  m.state === 'open' &&
                  m.approval_count >= 3 &&
                  m.head_id === m.current_head_id &&
                  m.changes?.length === 1,
              ) && (
                <label>
                  选定合入候选（可选）
                  <select name="merge" defaultValue="">
                    <option value="">本议题不涉及候选选择</option>
                    {merges
                      .filter(
                        (m) =>
                          m.state === 'open' &&
                          m.approval_count >= 3 &&
                          m.head_id === m.current_head_id &&
                          m.changes?.length === 1,
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <ModalActions>
              <button className="button primary" disabled={busy}>
                保存结论
              </button>
            </ModalActions>
          </form>
        </Modal>
      )}
    </section>
  );
}

function IssueSource({ issue }: { issue: KnowledgeIssue }) {
  if (!issue.source_json) return null;
  let source: { kind: string; title: string; quote: string; comment: string; author_name: string };
  try {
    source = JSON.parse(issue.source_json);
  } catch {
    return null;
  }
  return (
    <section className="kb-issue-source">
      <p className="kb-muted">
        来自{source.kind === 'category' ? '标签解释' : '文档'}「{source.title}」的批注
      </p>
      <blockquote>{source.quote}</blockquote>
      <p>
        {source.author_name}：{source.comment}
      </p>
    </section>
  );
}
