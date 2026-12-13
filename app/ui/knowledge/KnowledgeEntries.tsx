import { reviewDeadline } from '../KnowledgeReview';
import { remainingVoteTime } from '../../shared/knowledge';
import type { KnowledgeVersion } from '../../shared/knowledge';
import { TagChip } from '../TagCatalog';
import type { useKnowledgeNavigation, Scope } from './navigation';
import type { useKnowledgeData } from './data';
import { tagsFor, type knowledgeIndex } from './indexModel';

const knowledgeDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function Byline({ name, at }: { name: string; at: string }) {
  return (
    <>
      <span>{name}</span>
      <time dateTime={at}>{knowledgeDate.format(new Date(at))}</time>
    </>
  );
}

function IndexTitle({ title, tags = [] }: { title: string; tags?: KnowledgeVersion['tags'] }) {
  return (
    <span className="kb-index-row-main">
      <span className="kb-index-title">{title}</span>
      {!!tags.length && (
        <span className="kb-index-tag">
          <TagChip tag={tags[0]} />
          {tags.length > 1 && <small aria-label={'另有 ' + (tags.length - 1) + ' 个标签'}>+{tags.length - 1}</small>}
        </span>
      )}
    </span>
  );
}

function ReviewIndexEntry({
  title,
  tags,
  author,
  count,
  voted,
  deadline,
  expires,
  selected,
  onSelect,
}: {
  title: string;
  tags?: KnowledgeVersion['tags'];
  author: string;
  count: number;
  voted: boolean;
  deadline: string;
  expires?: string | null;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      className={'kb-entry kb-review-entry' + (selected ? ' selected' : '')}
      onClick={onSelect}
    >
      <IndexTitle title={title} tags={tags} />
      <span className="kb-index-meta">
        <span>{author}</span>
        {deadline && <time dateTime={expires ?? undefined}>{deadline}</time>}
        <span>
          {count}/3{voted ? ' · 已认可' : ''}
        </span>
      </span>
    </button>
  );
}

export function KnowledgeEntries({
  data,
  index,
  navigation,
  all,
  visibleScope,
  now,
  selectDocument,
  selectTagReview,
  selectReview,
}: {
  data: ReturnType<typeof useKnowledgeData>;
  index: ReturnType<typeof knowledgeIndex>;
  navigation: ReturnType<typeof useKnowledgeNavigation>;
  all: boolean;
  visibleScope: Scope;
  now: number;
  selectDocument: (id: string, branchId: string) => void;
  selectTagReview: (id: string) => void;
  selectReview: (id: string, head: string, bid: string) => void;
}) {
  const { documentId, branchId, tagProposalId, reviewId, scope, mode } = navigation;
  const simple = mode === 'simple';
  const { drafts, list, refresh, search, category } = data;
  const { tagDrafts, visibleReviews, visibleTagReviews, listError, listLoading, noDocuments } = index;
  function renderDocuments(items: KnowledgeVersion[], fallbackBranch: string) {
    return items.map((item) => {
      const bid = item.branch_id ?? fallbackBranch;
      const selected = item.document_id === documentId && bid === branchId;
      const excerpt =
        simple && bid === 'main'
          ? item.body.split('\n').find((line) => line.trim() && !/^#{1,3}\s/.test(line.trim())) ||
            item.body.replace(/^#+\s*/, '').trim()
          : '';
      return (
        <button
          type="button"
          key={bid + ':' + item.document_id}
          aria-current={selected || undefined}
          className={'kb-entry' + (selected ? ' selected' : '')}
          onClick={() => selectDocument(item.document_id, bid)}
        >
          {simple ? (
            <>
              <IndexTitle title={item.title} tags={tagsFor(item)} />
              {excerpt ? (
                <span className="kb-index-excerpt">{excerpt}</span>
              ) : (
                <span className="kb-index-meta">
                  <Byline name={item.author_name} at={item.created_at} />
                </span>
              )}
            </>
          ) : (
            <div>
              <h2>{item.title}</h2>
              <p>{item.body.replace(/^#+\s*/gm, '').replace(/\n/g, ' ')}</p>
            </div>
          )}
        </button>
      );
    });
  }
  return (
    <div className="kb-entries">
      {listError && (
        <p className="kb-list-message form-error" role="alert">
          {listError}{' '}
          <button className="text-button" onClick={refresh}>
            重试
          </button>
        </p>
      )}
      {listLoading && (
        <p className="kb-list-message" role="status">
          正在读取…
        </p>
      )}
      {all && (
        <>
          {(drafts.items.length > 0 || tagDrafts.length > 0) && (
            <section className="kb-index-group" aria-label="我的草稿">
              <h2>我的草稿</h2>
              {renderDocuments(drafts.items, 'main')}
              {tagDrafts.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  aria-current={p.id === tagProposalId || undefined}
                  className={'kb-entry' + (p.id === tagProposalId ? ' selected' : '')}
                  onClick={() => selectTagReview(p.id)}
                >
                  <IndexTitle title={p.draft!.name} />
                  <span className="kb-index-meta">标签草稿</span>
                </button>
              ))}
              {drafts.next !== null && (
                <button className="button quiet kb-index-more" disabled={drafts.loadingMore} onClick={drafts.more}>
                  加载更多草稿
                </button>
              )}
            </section>
          )}
          {!!visibleReviews.length && (
            <section className="kb-index-group" aria-label="待认可">
              <h2>待认可</h2>
              {visibleReviews.map((merge) => (
                <ReviewIndexEntry
                  key={merge.id}
                  title={merge.title}
                  tags={merge.changes?.[0]?.tags}
                  author={merge.author_name}
                  count={merge.approval_count}
                  voted={!!merge.approved_by_me}
                  selected={merge.id === reviewId}
                  deadline={reviewDeadline(merge, now)}
                  expires={merge.expires_at}
                  onSelect={() => selectReview(merge.id, merge.head_id, merge.branch_id)}
                />
              ))}
            </section>
          )}
          {!!visibleTagReviews.length && (
            <section className="kb-index-group" aria-label="标签待认可">
              <h2>标签待认可</h2>
              {visibleTagReviews.map((proposal) => (
                <ReviewIndexEntry
                  key={proposal.id}
                  title={proposal.name}
                  author={proposal.author_name}
                  count={proposal.approval_count}
                  voted={!!proposal.approved_by_me}
                  selected={proposal.id === tagProposalId}
                  deadline={remainingVoteTime(proposal.expires_at, Math.max(now, Date.parse(proposal.created_at) || 0))}
                  expires={proposal.expires_at}
                  onSelect={() => selectTagReview(proposal.id)}
                />
              ))}
            </section>
          )}
        </>
      )}
      {all
        ? !!list.items.length && (
            <section className="kb-index-group" aria-label="已入库">
              {(drafts.items.length > 0 ||
                tagDrafts.length > 0 ||
                visibleReviews.length > 0 ||
                visibleTagReviews.length > 0) && <h2>已入库</h2>}
              {renderDocuments(list.items, 'main')}
            </section>
          )
        : renderDocuments(list.items, scope === 'branch' ? branchId : 'main')}
      {!listLoading && !listError && noDocuments && (
        <p className="kb-list-message">
          {search || category
            ? '没有符合条件的文档。'
            : all
              ? '还没有文档。'
              : visibleScope === 'drafts'
                ? '还没有草稿。'
                : visibleScope === 'public'
                  ? '暂无公开候审的文档。'
                  : '还没有已入库文档。'}
        </p>
      )}
      {list.next !== null && (
        <button className="button quiet kb-index-more" disabled={list.loadingMore} onClick={list.more}>
          {all ? '加载更多已入库文档' : '加载更多文档'}
        </button>
      )}
    </div>
  );
}
