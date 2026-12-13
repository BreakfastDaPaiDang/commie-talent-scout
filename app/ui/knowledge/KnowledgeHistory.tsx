import { useEffect, useState } from 'react';
import { KnowledgeVersionModal } from '../KnowledgeHistoryDetails';
import type { KnowledgeApi, KnowledgeCommit } from '../../shared/knowledge';

export function KnowledgeHistory({ api, branchId }: { api: KnowledgeApi; branchId: string }) {
  const [commits, setCommits] = useState<KnowledgeCommit[]>([]),
    [next, setNext] = useState<number | null>(null),
    [commitId, setCommitId] = useState<string | null>(null),
    [error, setError] = useState('');
  const path = '/history?branch_id=' + encodeURIComponent(branchId);
  useEffect(() => {
    let active = true;
    setCommitId(null);
    setCommits([]);
    setNext(null);
    setError('');
    api
      .read<{ commits: KnowledgeCommit[]; next_offset: number | null }>(path)
      .then((r) => {
        if (active) {
          setCommits(r.commits);
          setNext(r.next_offset);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, path]);
  return (
    <section className="kb-history">
      <h1>历史</h1>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {commits.map((c) => (
        <button key={c.id} className="kb-history-row" onClick={() => setCommitId(c.id)}>
          <strong>{c.message}</strong>
          <span>
            {c.author_name} · {new Date(c.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
          </span>
        </button>
      ))}
      {!commits.length && <p className="kb-muted">还没有提交记录</p>}
      {next !== null && (
        <button
          className="button"
          onClick={async () => {
            try {
              const r = await api.read<{ commits: KnowledgeCommit[]; next_offset: number | null }>(
                path + '&offset=' + next,
              );
              setCommits((old) => [...old, ...r.commits]);
              setNext(r.next_offset);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          更早的记录
        </button>
      )}
      {commitId && <KnowledgeVersionModal api={api} target={{ branchId, commitId }} close={() => setCommitId(null)} />}
    </section>
  );
}
