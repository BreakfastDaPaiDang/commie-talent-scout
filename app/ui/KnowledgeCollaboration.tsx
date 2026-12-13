import { useEffect, useState } from 'react';
import { Modal, ModalActions } from './Modal';
import { reviewDeadline, reviewStatus, votingClosed } from './KnowledgeReview';
import { KnowledgeDocumentScopes } from './knowledge/KnowledgeDocumentScopes';
import type {
  KnowledgeApi,
  KnowledgeBranch,
  KnowledgeCommit,
  KnowledgeDiff,
  KnowledgeIssue,
  KnowledgeMerge,
} from '../shared/knowledge';

export function KnowledgeBranchForm({
  api,
  close,
  done,
}: {
  api: KnowledgeApi;
  close: () => void;
  done: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Modal title="新建分支" onClose={close} busy={busy}>
      <form
        className="kb-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setBusy(true);
          setError('');
          try {
            const result = await api.write<{ id: string }>('/branches', { name: data.get('name') });
            done(result.id);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          分支名称
          <input name="name" placeholder="例如：补充审核依据" maxLength={80} required />
        </label>
        <p className="kb-muted">从当前主分支开始修改。</p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            新建分支
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}

function BranchGraph({
  commits,
  branches,
  current,
}: {
  commits: KnowledgeCommit[];
  branches: KnowledgeBranch[];
  current: KnowledgeBranch;
}) {
  const lanes = [...new Set(['main', ...commits.map((c) => c.branch_id)])],
    positions = new Map(commits.map((c, i) => [c.id, { x: 20 + lanes.indexOf(c.branch_id) * 24, y: 24 + i * 46 }])),
    width = Math.max(70, lanes.length * 24 + 20);
  return (
    <div className="kb-graph" aria-label={'提交关系图，当前分支：' + current.name}>
      <div className="kb-graph-scroll">
        <svg width={width} height={Math.max(48, commits.length * 46)} aria-hidden="true">
          {commits.flatMap((c) =>
            [c.parent_id, c.merge_parent_id].filter(Boolean).map((parent) => {
              const a = positions.get(c.id)!,
                b = positions.get(parent!);
              return b ? (
                <path
                  key={c.id + parent}
                  d={`M${a.x},${a.y} C${a.x},${(a.y + b.y) / 2} ${b.x},${(a.y + b.y) / 2} ${b.x},${b.y}`}
                  fill="none"
                  stroke={c.branch_id === 'main' ? 'var(--red)' : '#6d8eb6'}
                  strokeWidth="2"
                />
              ) : null;
            }),
          )}
          {commits.map((c) => {
            const p = positions.get(c.id)!;
            return (
              <circle
                key={c.id}
                cx={p.x}
                cy={p.y}
                r={c.id === current.head_id ? 7 : 4}
                fill={c.id === current.head_id ? 'var(--paper)' : 'var(--red)'}
                stroke="var(--red)"
                strokeWidth="2"
              />
            );
          })}
        </svg>
        <ol>
          {commits.map((c) => (
            <li key={c.id}>
              <span>{branches.find((b) => b.id === c.branch_id)?.name ?? '历史分支'}</span>
              <strong>{c.message}</strong>
              {c.id === current.head_id && <b className="kb-current">当前</b>}
              <small>{c.id.slice(0, 8)}</small>
            </li>
          ))}
        </ol>
      </div>
      {!commits.length && <p className="kb-muted">还没有提交。新建分支后可以开始写第一篇文档。</p>}
    </div>
  );
}

export function KnowledgeBranches({
  api,
  actorId,
  branches,
  branchId,
  writable,
  revision,
  now,
  onBranch,
  onChanged,
  onNew,
  onIssue,
  onReview,
}: {
  api: KnowledgeApi;
  actorId: string;
  branches: KnowledgeBranch[];
  branchId: string;
  writable: boolean;
  revision: number;
  now: number;
  onBranch: (id: string) => void;
  onChanged: () => void;
  onNew: () => void;
  onIssue: () => void;
  onReview: (merge: KnowledgeMerge) => void;
}) {
  const [data, setData] = useState<{ branch: KnowledgeBranch; main: KnowledgeBranch; changes: KnowledgeDiff[] } | null>(
      null,
    ),
    [merges, setMerges] = useState<KnowledgeMerge[]>([]),
    [commits, setCommits] = useState<KnowledgeCommit[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [proposal, setProposal] = useState(false),
    [accepting, setAccepting] = useState<KnowledgeMerge | null>(null),
    [sharing, setSharing] = useState(false),
    [deleting, setDeleting] = useState<KnowledgeBranch | null>(null);
  useEffect(() => {
    let active = true;
    setError('');
    setData(null);
    Promise.all([
      api.read<NonNullable<typeof data>>('/diff?branch_id=' + encodeURIComponent(branchId)),
      api.read<{ merges: KnowledgeMerge[] }>('/merges'),
      api.read<{ commits: KnowledgeCommit[] }>('/history?branch_id=' + encodeURIComponent(branchId)),
    ])
      .then(([d, m, h]) => {
        if (active) {
          setData(d);
          setMerges(m.merges);
          setCommits(h.commits);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, branchId, revision]);
  async function act(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await api.write(path, body);
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const current = data?.branch,
    merge = merges.find((m) => m.branch_id === branchId && m.state === 'open'),
    mergeExpired = !!merge && (merge.expired || (merge.approval_count < 3 && votingClosed(merge, now))),
    changeIds = new Set(data?.changes.map((change) => change.document_id)),
    qualified = merges.filter(
      (m) =>
        m.state === 'open' &&
        !m.expired &&
        m.head_id === m.current_head_id &&
        m.approval_count >= 3 &&
        (m.changes?.length ?? 0) <= 1 &&
        (m.id === merge?.id || m.changes?.some((change) => changeIds.has(change.document_id))),
    );
  return (
    <section className="kb-branches">
      <header className="kb-section-head">
        <h1>分支</h1>
        {writable && (
          <div className="kb-branch-actions">
            {current && current.id !== 'main' && current.owner_id === actorId && (
              <button className="text-button" onClick={() => setDeleting(current)}>
                删除分支
              </button>
            )}
            <button className="button primary" onClick={onNew}>
              ＋ 新建分支
            </button>
          </div>
        )}
      </header>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="kb-branch-choices">
        {branches.map((b) => (
          <button key={b.id} className={branchId === b.id ? 'active' : ''} onClick={() => onBranch(b.id)}>
            {b.name}
            {b.visibility === 'private' && <small>私人</small>}
            {b.state === 'merged' && <small>已合入</small>}
          </button>
        ))}
      </div>
      {current && <BranchGraph commits={commits} branches={branches} current={current} />}
      {qualified.length > 1 && (
        <div className="kb-notice">
          有 {qualified.length} 个候选达到三人同意，保留并存。请通过会议或
          <button className="text-button" onClick={onIssue}>
            议题
          </button>
          确定本次合入对象。
        </div>
      )}
      {branchId === 'main' ? (
        <div className="kb-merge-list">
          <h2>合并请求</h2>
          {merges
            .filter((m) => m.state === 'open')
            .map((m) => (
              <button className="kb-merge-row" key={m.id} onClick={() => onBranch(m.branch_id)}>
                <strong>{m.title}</strong>
                <span>{reviewStatus(m, now) + ' · ' + m.approval_count + ' / 3 人同意'}</span>
              </button>
            ))}
          {!merges.some((m) => m.state === 'open') && <p className="kb-muted">没有待处理的合并请求</p>}
        </div>
      ) : (
        data && (
          <>
            <header className="kb-section-head">
              <h2>{current?.name} → 主分支</h2>
              {current?.visibility === 'private' && current.owner_id === actorId && writable && (
                <button className="button" onClick={() => setSharing(true)}>
                  共享此分支
                </button>
              )}
            </header>
            <p className="kb-muted">
              {data.changes.length} 篇文档有修改{current?.visibility === 'private' ? ' · 仅你可见' : ''}
            </p>
            {data.changes.map((change) => (
              <section className="kb-diff" key={change.document_id}>
                <h3>
                  {change.proposed.title}
                  {!!change.proposed.deleted && <span className="kb-badge">移除文档</span>}
                </h3>
                {change.conflict && <p className="form-error">主分支也修改了这篇文档，需要先处理冲突。</p>}
                <div className="kb-diff-columns">
                  <div>
                    <h4>当前主分支</h4>
                    {change.current && !change.current.deleted && <KnowledgeDocumentScopes version={change.current} />}
                    <p>{change.current?.deleted ? '已移除' : (change.current?.body ?? '尚无此文档')}</p>
                  </div>
                  <div>
                    <h4>分支版本</h4>
                    {!change.proposed.deleted && <KnowledgeDocumentScopes version={change.proposed} />}
                    <p>{change.proposed.deleted ? '移除这篇文档' : change.proposed.body}</p>
                  </div>
                </div>
                {writable && change.conflict && current?.state === 'open' && (
                  <div className="kb-form-actions">
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        act('/branches/resolve', {
                          branch_id: branchId,
                          expected_version: current.version,
                          main_version: data.main.version,
                          document_id: change.document_id,
                          choice: 'main',
                        })
                      }
                    >
                      保留主分支版本
                    </button>
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() =>
                        act('/branches/resolve', {
                          branch_id: branchId,
                          expected_version: current.version,
                          main_version: data.main.version,
                          document_id: change.document_id,
                          choice: 'branch',
                        })
                      }
                    >
                      保留分支版本
                    </button>
                  </div>
                )}
              </section>
            ))}
            {merge && (
              <section className="kb-merge-status">
                <h3>{merge.title}</h3>
                <p>{merge.reason}</p>
                <p>
                  {reviewStatus(merge, now)} · {merge.approval_count} / 3 人同意
                  {reviewDeadline(merge, now) && (
                    <>
                      {' '}
                      · <time dateTime={merge.expires_at!}>{reviewDeadline(merge, now)}</time>
                    </>
                  )}
                </p>
                {data.changes.length > 1 ? (
                  <>
                    <p>这项旧审核包含多篇文档。</p>
                    <button className="button" onClick={() => onReview(merge)}>
                      查看逐篇审核
                    </button>
                  </>
                ) : (
                  writable &&
                  merge.head_id === merge.current_head_id &&
                  !mergeExpired && (
                    <div className="kb-form-actions">
                      <button
                        className="button"
                        disabled={busy || !!merge.approved_by_me || votingClosed(merge, now)}
                        onClick={() => act('/merges/approve', { id: merge.id, head_id: merge.head_id })}
                      >
                        {merge.approved_by_me ? '我已同意' : '同意这次修改'}
                      </button>
                      <button
                        className="button primary"
                        disabled={busy || merge.approval_count < 3 || data.changes.some((c) => c.conflict)}
                        onClick={() => setAccepting(merge)}
                      >
                        合入主分支
                      </button>
                    </div>
                  )
                )}
              </section>
            )}
            {writable &&
              current?.state === 'open' &&
              current.owner_id === actorId &&
              current.visibility === 'members' &&
              data.changes.length === 1 &&
              (!merge || mergeExpired || merge.head_id !== merge.current_head_id) && (
                <button className="button primary" onClick={() => setProposal(true)}>
                  {merge ? '更新合并请求' : '提交合并请求'}
                </button>
              )}
          </>
        )
      )}
      {deleting && (
        <DeleteBranch
          api={api}
          branch={deleting}
          close={() => setDeleting(null)}
          done={() => {
            setDeleting(null);
            onBranch('main');
            onChanged();
          }}
        />
      )}
      {proposal && current && (
        <Modal title="提交合并请求" onClose={() => setProposal(false)} busy={busy}>
          <form
            className="kb-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              if (
                await act('/merges', {
                  branch_id: branchId,
                  expected_version: current.version,
                  title: form.get('title'),
                  reason: form.get('reason'),
                })
              )
                setProposal(false);
            }}
          >
            <label>
              标题
              <input name="title" defaultValue={current.name} required maxLength={200} />
            </label>
            <label>
              修改理由
              <textarea name="reason" rows={4} required maxLength={4000} />
            </label>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <ModalActions>
              <button className="button primary" disabled={busy}>
                提交
              </button>
            </ModalActions>
          </form>
        </Modal>
      )}
      {accepting && data && (
        <MergeChoice
          api={api}
          merge={accepting}
          mainVersion={data.main.version}
          multiple={qualified.length > 1}
          close={() => setAccepting(null)}
          done={() => {
            setAccepting(null);
            onChanged();
            onBranch('main');
          }}
        />
      )}
      {sharing && current && (
        <Modal title="共享此分支" onClose={() => setSharing(false)} busy={busy}>
          <div className="kb-form">
            <p>共享范围仅限此分支。其他正式成员可阅读其中全部文档和批注。</p>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <ModalActions>
              <button
                className="button primary"
                disabled={busy}
                onClick={async () => {
                  if (await act('/branches/share', { branch_id: branchId, expected_version: current.version }))
                    setSharing(false);
                }}
              >
                确认共享
              </button>
            </ModalActions>
          </div>
        </Modal>
      )}
    </section>
  );
}

function DeleteBranch({
  api,
  branch,
  close,
  done,
}: {
  api: KnowledgeApi;
  branch: KnowledgeBranch;
  close: () => void;
  done: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Modal title="删除分支" onClose={close} busy={busy}>
      <form
        className="kb-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api.write('/branches/delete', { branch_id: branch.id, expected_version: branch.version });
            done();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>确认删除“{branch.name}”？</p>
        <p className="kb-muted">该分支将从列表移除，未完成的审核会关闭。已合入主分支的内容和历史记录保留。</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            {busy ? '正在删除…' : '确认删除'}
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}

function MergeChoice({
  api,
  merge,
  mainVersion,
  multiple,
  close,
  done,
}: {
  api: KnowledgeApi;
  merge: KnowledgeMerge;
  mainVersion: number;
  multiple: boolean;
  close: () => void;
  done: () => void;
}) {
  const [kind, setKind] = useState('meeting'),
    [issues, setIssues] = useState<KnowledgeIssue[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (!multiple) return;
    let active = true;
    void (async () => {
      const all: KnowledgeIssue[] = [];
      let offset: number | null = 0;
      do {
        const r: { issues: KnowledgeIssue[]; next_offset: number | null } = await api.read<{
          issues: KnowledgeIssue[];
          next_offset: number | null;
        }>('/issues?offset=' + offset);
        all.push(...r.issues);
        offset = r.next_offset;
      } while (offset !== null);
      if (active) setIssues(all.filter((i) => i.state === 'closed' && i.selected_merge_id === merge.id));
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [api, merge.id, multiple]);
  return (
    <Modal title="合入主分支" onClose={close} busy={busy}>
      <form
        className="kb-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setBusy(true);
          setError('');
          try {
            await api.write('/merges/accept', {
              id: merge.id,
              head_id: merge.head_id,
              main_version: mainVersion,
              ...(multiple
                ? {
                    selection:
                      kind === 'meeting' ? { kind, notes: form.get('notes') } : { kind, issue_id: form.get('issue') },
                  }
                : {}),
            });
            done();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>将“{merge.title}”的已确认修改纳入当前共识。</p>
        {multiple && (
          <>
            <label>
              选择依据
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="meeting">会议结论</option>
                <option value="issue">议题结论</option>
              </select>
            </label>
            {kind === 'meeting' ? (
              <label>
                会议结论
                <textarea
                  name="notes"
                  placeholder="记录会议时间、参与者及选择此方案的结论"
                  rows={5}
                  required
                  maxLength={4000}
                />
              </label>
            ) : (
              <label>
                选择已形成结论的议题
                <select name="issue" required defaultValue="">
                  <option value="" disabled>
                    请选择议题
                  </option>
                  {issues.map((i) => (
                    <option key={i.id} value={i.id}>
                      #{i.number} {i.title}
                    </option>
                  ))}
                </select>
                {!issues.length && <small>先在议题中记录选定这个候选的结论。</small>}
              </label>
            )}
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <ModalActions>
          <button className="button primary" disabled={busy}>
            确认合入
          </button>
        </ModalActions>
      </form>
    </Modal>
  );
}
