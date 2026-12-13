import { useEffect, useRef, useState } from 'react';
import type { KnowledgeApi, KnowledgeComment } from '../shared/knowledge';

export type CommentTarget = {
  branch_id?: string;
  document_id?: string;
  category_id?: string;
  issue_id?: string;
  review_id?: string;
  head_id?: string;
};

type CommentPage = { comments: KnowledgeComment[]; next_offset: number | null };
const emptyComments: CommentPage = { comments: [], next_offset: null };
export function useKnowledgeComments(api: KnowledgeApi, target: CommentTarget, annotations = false, revision?: number) {
  const path =
    '/comments?' + new URLSearchParams({ ...target, ...(annotations ? { annotations: '1' } : {}) }).toString();
  const [result, setResult] = useState<{ path: string; page: CommentPage }>({ path, page: emptyComments });
  const page = result.path === path ? result.page : emptyComments,
    [refresh, setRefresh] = useState(0),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  useEffect(() => {
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    api
      .read<CommentPage>(path)
      .then((page) => {
        if (request === sequence.current) setResult({ path, page });
      })
      .catch((e) => {
        if (request === sequence.current) setError(e.message);
      })
      .finally(() => {
        if (request === sequence.current) setLoading(false);
      });
    return () => {
      sequence.current++;
    };
  }, [api, path, revision, refresh]);
  async function more() {
    if (loading || page.next_offset === null) return;
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const next = await api.read<CommentPage>(path + '&offset=' + page.next_offset);
      if (request === sequence.current)
        setResult((old) => ({
          path,
          page: {
            comments: [...new Map([...old.page.comments, ...next.comments].map((c) => [c.id, c])).values()],
            next_offset: next.next_offset,
          },
        }));
    } catch (e) {
      if (request === sequence.current) setError((e as Error).message);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }
  return {
    comments: page.comments,
    next: page.next_offset,
    more,
    error,
    loading,
    reload: () => setRefresh((v) => v + 1),
  };
}
export function CommentForm({
  api,
  target,
  onSaved,
  placeholder = '写下评论…',
  label = '发送',
  extra = {},
  onCancel,
}: {
  api: KnowledgeApi;
  target: CommentTarget;
  onSaved: () => void;
  placeholder?: string;
  label?: string;
  extra?: Record<string, unknown>;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className="kb-comment-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!body.trim()) return;
        setBusy(true);
        setError('');
        try {
          await api.write('/comments', { ...target, ...extra, body });
          setBody('');
          onSaved();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <textarea
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={8000}
        rows={2}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        required
      />
      <div className="kb-form-actions">
        {onCancel && (
          <button type="button" className="button quiet" onClick={onCancel} disabled={busy}>
            取消
          </button>
        )}
        <button className="button primary" disabled={busy || !body.trim()}>
          {busy ? '发送中…' : label}
        </button>
      </div>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </form>
  );
}
export function CommentItem({
  comment,
  api,
  target,
  onSaved,
  writable,
}: {
  comment: KnowledgeComment;
  api: KnowledgeApi;
  target: CommentTarget;
  onSaved: () => void;
  writable: boolean;
}) {
  const [reply, setReply] = useState(false);
  return (
    <div className={'kb-comment ' + (comment.parent_id ? 'kb-reply' : '')}>
      <div className="kb-comment-meta">
        <strong>{comment.author_name}</strong>
        <time dateTime={comment.created_at}>
          {new Date(comment.created_at).toLocaleString('zh-CN', {
            timeZone: 'Asia/Shanghai',
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
        {writable && (
          <button className="text-button" onClick={() => setReply((v) => !v)}>
            回复
          </button>
        )}
      </div>
      <p>{comment.body}</p>
      {reply && (
        <CommentForm
          api={api}
          target={target}
          extra={{ parent_id: comment.id }}
          placeholder={'回复 ' + comment.author_name + '…'}
          onSaved={() => {
            setReply(false);
            onSaved();
          }}
          onCancel={() => setReply(false)}
        />
      )}
    </div>
  );
}
export function Discussion({
  api,
  target,
  writable,
  title = '留言',
}: {
  api: KnowledgeApi;
  target: CommentTarget;
  writable: boolean;
  title?: string;
}) {
  const state = useKnowledgeComments(api, target);
  return (
    <section className="kb-discussion">
      <h3>{title}</h3>
      {state.error && (
        <p role="alert" className="form-error">
          {state.error}
        </p>
      )}
      {state.comments.map((c) => (
        <CommentItem key={c.id} comment={c} api={api} target={target} writable={writable} onSaved={state.reload} />
      ))}
      {state.next !== null && (
        <button className="text-button" onClick={state.more}>
          更多留言
        </button>
      )}
      {!state.comments.length && <p className="kb-muted">还没有留言</p>}
      {writable && <CommentForm api={api} target={target} onSaved={state.reload} />}
    </section>
  );
}
