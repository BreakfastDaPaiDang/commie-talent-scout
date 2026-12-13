import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { ShareLink } from './ShareLink';
import { KnowledgeCategoryDrawer, KnowledgeCategoryEditor } from './KnowledgeCategories';
import { KnowledgeReviewBar, KnowledgeReviewDetail } from './KnowledgeReview';
import { KnowledgeTagReviewDetail } from './KnowledgeTagProposals';
import { knowledgeDocumentPath } from '../shared/knowledge';
import { KnowledgeHelp, KnowledgeHelpButton } from './KnowledgeHelp';
import { KnowledgeBranches, KnowledgeBranchForm } from './KnowledgeCollaboration';
import type {
  KnowledgeApi,
  KnowledgeCategory,
  KnowledgeIdentity,
  KnowledgeSubmission,
  KnowledgeVersion,
} from '../shared/knowledge';
import { TagCatalog } from './TagCatalog';
import { Modal } from './Modal';
import { KnowledgeEditor, RemoveDocument } from './knowledge/KnowledgeEditor';
import { useKnowledgeNavigation, type Tab, type Scope } from './knowledge/navigation';
import { useKnowledgeData } from './knowledge/data';
import { KnowledgeHistory } from './knowledge/KnowledgeHistory';
import { KnowledgeIssues } from './knowledge/KnowledgeIssues';
import { KnowledgeEntries } from './knowledge/KnowledgeEntries';
import { knowledgeIndex, useFirstSelection } from './knowledge/indexModel';
import { KnowledgeArticle } from './knowledge/KnowledgeArticle';
import './knowledge.css';
import './knowledge-workbench.css';
import './knowledge-index.css';

const versionTabs: [Tab, string][] = [
  ['content', '内容'],
  ['issues', '议题'],
  ['branches', '分支'],
  ['history', '历史'],
];
const noSelection = {
  documentId: null,
  versionId: null,
  reviewId: null,
  reviewHead: null,
  issueId: null,
  tagProposalId: null,
};
export function KnowledgeWorkspace({ api, identity }: { api: KnowledgeApi; identity: KnowledgeIdentity }) {
  const canWrite = identity.can_write;
  const navigation = useKnowledgeNavigation(canWrite);
  const {
    scope,
    issueId,
    reviewId,
    reviewHead,
    tagProposalId,
    mode,
    branchId,
    documentId,
    versionId,
    tab,
    mobileDetail,
    navigate,
  } = navigation;
  const data = useKnowledgeData(api, canWrite, navigation);
  const {
    revision,
    merges,
    branches,
    category,
    setCategory,
    query,
    setQuery,
    doc,
    historical,
    publicReview,
    publishDirectly,
    publishedFromBranch,
    loadingDoc,
    loadingMerges,
    reviewError,
    tagQueue,
    tagDetail,
    error,
    refresh,
  } = data;
  const workspace = useRef<HTMLElement>(null);
  const detailScroll = useRef<HTMLDivElement>(null);
  const [newCategory, setNewCategory] = useState(false);
  const [notice, setNotice] = useState('');
  const [newBranch, setNewBranch] = useState(false);
  const [editor, setEditor] = useState<{ document?: KnowledgeVersion } | null>(null);
  const [categoryPanel, setCategoryPanel] = useState<{ tag: KnowledgeCategory; branchId: string } | null>(null);
  const [tagPicker, setTagPicker] = useState(false);
  const [tagQuery, setTagQuery] = useState('');
  const [tagError, setTagError] = useState('');
  const tagInspection = useRef<symbol | null>(null);
  const [removing, setRemoving] = useState(false);
  const [help, setHelp] = useState(false);
  const [now, setNow] = useState(Date.now);
  const branch = branches.find((b) => b.id === branchId);
  const review = merges.find((merge) => merge.id === reviewId);
  const simple = mode === 'simple';
  const all = canWrite && simple && scope === 'all';
  const visibleScope =
    scope === 'branch'
      ? branchId === 'main'
        ? 'main'
        : branch?.visibility === 'private'
          ? 'drafts'
          : 'public'
      : scope;

  useEffect(() => {
    if (!canWrite) return;
    const timer = window.setTimeout(() => {
      const currentTime = Date.now();
      setNow(currentTime);
      if (
        merges.some((merge) => {
          if (merge.state !== 'open' || merge.voting_closed || !merge.expires_at) return false;
          const deadline = Date.parse(merge.expires_at);
          return now < deadline && deadline <= currentTime;
        })
      )
        refresh();
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [canWrite, merges, now, refresh]);

  useEffect(() => {
    detailScroll.current?.scrollTo(0, 0);
  }, [reviewId, tagProposalId, documentId, versionId, branchId, tab]);

  useEffect(() => {
    if (review && review.branch_id !== branchId) navigate({ branchId: review.branch_id }, 'replace');
  }, [review, branchId, navigate]);

  useEffect(() => {
    if (tab !== 'content' || !publishedFromBranch || !documentId || branchId === 'main') return;
    navigate(
      { ...noSelection, branchId: 'main', scope: simple ? 'all' : 'main', documentId, versionId, mobileDetail },
      'replace',
    );
  }, [publishedFromBranch, branchId, documentId, versionId, tab, simple, mobileDetail, navigate]);

  const index = knowledgeIndex(data, navigation, all, identity.id, now);
  const { activeReviews, tags, listLoading } = index;
  useFirstSelection(navigation, data, index, all);

  function selectTag(id: string) {
    if (id === category) return;
    setCategory(id);
    navigate({ ...noSelection, branchId: scope === 'branch' ? branchId : 'main', mobileDetail: false }, 'replace');
    setNotice('');
  }

  function selectBranch(id: string) {
    const retain = id === branchId && !reviewId;
    navigate({ scope: 'branch', branchId: id, ...(retain ? {} : noSelection) });
    setCategory('');
    setCategoryPanel(null);
    setNotice('');
  }

  function selectScope(value: Scope) {
    const retain = simple && branchId === 'main' && documentId;
    navigate({
      ...noSelection,
      scope: value,
      branchId: 'main',
      tab: 'content',
      mobileDetail: false,
      documentId: retain || null,
    });
    if (!simple) setCategory('');
    setCategoryPanel(null);
    setNotice('');
  }

  function selectReview(id: string, head: string, bid: string) {
    navigate({
      ...noSelection,
      mode: 'simple',
      scope: 'all',
      reviewId: id,
      reviewHead: head,
      branchId: bid,
      tab: 'content',
      mobileDetail: true,
    });
    setNotice('');
  }

  function selectTagReview(id: string) {
    navigate({
      ...noSelection,
      tagProposalId: id,
      mode: 'simple',
      scope: 'all',
      branchId: 'main',
      tab: 'content',
      mobileDetail: true,
    });
    setNotice('');
  }

  function tagEdited(tag: KnowledgeCategory, proposalId?: string) {
    if (proposalId && simple) {
      setCategoryPanel(null);
      setCategory('');
      setQuery('');
      selectTagReview(proposalId);
    } else {
      setCategoryPanel({ tag, branchId: simple ? 'main' : branchId });
    }
    refresh();
  }

  function openTab(value: Tab) {
    navigate({ mode: 'git', scope: simple ? 'branch' : scope, tab: value, tagProposalId: null, mobileDetail: true });
  }

  function openIssue(id: string) {
    navigate({
      mode: 'git',
      scope: simple ? 'branch' : scope,
      tab: 'issues',
      issueId: id,
      reviewId: null,
      reviewHead: null,
      tagProposalId: null,
      mobileDetail: true,
    });
    setCategoryPanel(null);
    refresh();
  }

  function collaborateOnReview() {
    if (!review) return;
    navigate({
      ...noSelection,
      mode: 'git',
      scope: 'branch',
      branchId: review.branch_id,
      tab: 'branches',
      mobileDetail: true,
    });
    setCategory('');
    setCategoryPanel(null);
  }

  function changeMode() {
    if (simple) {
      if (review) collaborateOnReview();
      else openTab(documentId ? 'content' : 'branches');
      return;
    }
    const candidate = activeReviews.find((merge) => merge.branch_id === branchId);
    if (candidate) selectReview(candidate.id, candidate.head_id, candidate.branch_id);
    else navigate({ mode: 'simple', scope: 'all', tab: 'content', issueId: null, mobileDetail: !!documentId });
  }

  function selectDocument(id: string, bid: string, nextScope = scope) {
    navigate({ ...noSelection, scope: nextScope, documentId: id, branchId: bid, tab: 'content', mobileDetail: true });
    setNotice('');
  }

  function selectPublishedDocument(id: string) {
    selectDocument(id, 'main', simple ? 'all' : 'main');
    refresh();
  }

  function finishSubmission(result: KnowledgeSubmission) {
    if (result.state === 'merged') {
      selectPublishedDocument(result.document_id);
    } else {
      if (simple) selectReview(result.id, result.head_id, result.branch_id);
      else selectDocument(result.document_id, result.branch_id, 'public');
      refresh();
    }
  }

  function closeTagPicker() {
    tagInspection.current = null;
    setTagPicker(false);
  }

  async function inspectTag(id: string) {
    const tagged = tags.get(id);
    if (!tagged) return;
    const proposal = tagged.tag.pending && tagQueue.data?.proposals.find((item) => item.category_id === id);
    if (proposal) {
      closeTagPicker();
      selectTagReview(proposal.id);
      return;
    }
    const request = Symbol();
    tagInspection.current = request;
    setTagError('');
    try {
      let tag = tagged.tag;
      if (!tag.version) {
        const result = await api.read<{ categories: KnowledgeCategory[] }>(
          '/categories?' + new URLSearchParams({ branch_id: tagged.branchId }),
        );
        const found = result.categories.find((item) => item.id === id);
        if (!found) throw new Error('这个标签已不可用。');
        tag = found;
      }
      if (tagInspection.current !== request) return;
      closeTagPicker();
      setCategoryPanel({ tag, branchId: tagged.branchId });
    } catch (error) {
      if (tagInspection.current === request) setTagError((error as Error).message);
    }
  }

  const openHelp = () => setHelp((value) => !value);
  const modeLabel = simple ? '版本协作' : '返回普通视图';
  const documentWritable = canWrite && versionId === null;
  const editorBranch = simple && !editor?.document ? branches.find((candidate) => candidate.id === 'main') : branch;
  const shareDocument = doc && (branchId === 'main' || branch?.visibility === 'members') && (
    <ShareLink path={knowledgeDocumentPath(doc.document_id, branchId, versionId ?? undefined)} label="分享文档" />
  );

  return (
    <main
      ref={workspace}
      className={
        'kb-workspace ' +
        (simple ? 'kb-index ' : '') +
        (mobileDetail ? 'kb-detail-visible ' : '') +
        (help ? 'kb-help-active' : '')
      }
    >
      <aside className="kb-list-pane" aria-label="知识库文档">
        <header className="kb-list-head">
          <h1>知识库</h1>
          {canWrite && (
            <button data-kb-help="new-entry" className="button primary" onClick={() => setEditor({})}>
              ＋ 新文档
            </button>
          )}
          <KnowledgeHelpButton list active={help} onClick={openHelp} />
        </header>
        {mode === 'git' && (
          <section className="kb-branch-box" aria-label="当前分支">
            <div>
              <span aria-hidden="true">⑂</span>
              <select aria-label="当前分支" value={branchId} onChange={(event) => selectBranch(event.target.value)}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id === 'main' ? '主分支' : b.name}
                    {b.id !== 'main' && b.visibility === 'private' ? ' · 私人' : ''}
                  </option>
                ))}
              </select>
            </div>
          </section>
        )}
        <div className="kb-list-navigation">
          <nav className="kb-library-views" aria-label="知识库范围">
            {simple ? (
              <>
                {canWrite && (
                  <button
                    data-kb-help="scope-all"
                    className={all ? 'active' : ''}
                    aria-pressed={all}
                    onClick={() => {
                      if (!all) selectScope('all');
                    }}
                  >
                    全部
                  </button>
                )}
                <button
                  data-kb-help="scope-main"
                  className={!all ? 'active' : ''}
                  aria-pressed={!all}
                  onClick={() => {
                    if (all) selectScope('main');
                  }}
                >
                  已入库
                </button>
              </>
            ) : (
              <>
                <button
                  data-kb-help="scope-main"
                  className={visibleScope === 'main' ? 'active' : ''}
                  aria-pressed={visibleScope === 'main'}
                  onClick={() => selectScope('main')}
                >
                  主分支
                </button>
                {canWrite && (
                  <>
                    <button
                      data-kb-help="scope-public"
                      className={visibleScope === 'public' ? 'active' : ''}
                      aria-pressed={visibleScope === 'public'}
                      onClick={() => selectScope('public')}
                    >
                      公开审核
                    </button>
                    <button
                      data-kb-help="scope-drafts"
                      className={visibleScope === 'drafts' ? 'active' : ''}
                      aria-pressed={visibleScope === 'drafts'}
                      onClick={() => selectScope('drafts')}
                    >
                      我的草稿
                    </button>
                  </>
                )}
              </>
            )}
          </nav>
          {canWrite && (
            <button className="button quiet kb-list-collaboration" onClick={changeMode}>
              {modeLabel}
            </button>
          )}
        </div>
        <div className="kb-list-filters">
          <div className="kb-search">
            <Icon name="search" size={18} />
            <input
              type="search"
              aria-label="搜索知识库"
              placeholder="搜索标题或正文"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={100}
            />
          </div>
          <button
            className="button quiet kb-tag-filter"
            aria-label="标签筛选"
            aria-haspopup="dialog"
            data-kb-help="tags"
            onClick={() => {
              setTagQuery('');
              setTagError('');
              setTagPicker(true);
            }}
          >
            {tags.get(category)?.tag.name ?? '标签筛选'}
          </button>
          {category && (
            <button className="button quiet kb-clear-tag" aria-label="清除标签筛选" onClick={() => selectTag('')}>
              ×
            </button>
          )}
        </div>
        <KnowledgeEntries
          data={data}
          index={index}
          navigation={navigation}
          all={all}
          visibleScope={visibleScope}
          now={now}
          selectReview={selectReview}
          selectDocument={selectDocument}
          selectTagReview={selectTagReview}
        />
      </aside>

      <section className="kb-detail-pane" aria-label="知识库内容">
        <div ref={detailScroll} className="kb-detail-scroll">
          <header className="kb-detail-toolbar">
            <button className="kb-mobile-back text-button" onClick={() => navigate({ mobileDetail: false }, 'replace')}>
              {tagProposalId ? '← 列表' : '← 文档'}
            </button>
            {canWrite && (
              <div className="kb-view-switch">
                <button className="button quiet" onClick={changeMode}>
                  {modeLabel}
                </button>
              </div>
            )}
            {!simple && shareDocument}
            <KnowledgeHelpButton active={help} onClick={openHelp} />
          </header>
          {mode === 'git' && (
            <nav className="kb-content-tabs" aria-label="知识库页面">
              {versionTabs
                .filter(([id]) => canWrite || id === 'content' || id === 'history')
                .map(([id, title]) => (
                  <button
                    data-kb-help={'tab-' + id}
                    key={id}
                    className={tab === id ? 'active' : ''}
                    aria-current={tab === id ? 'page' : undefined}
                    onClick={() => openTab(id)}
                  >
                    {title}
                  </button>
                ))}
            </nav>
          )}
          {error && (
            <div className="kb-notice error" role="alert">
              {error}
              <button className="text-button" onClick={refresh}>
                重试
              </button>
            </div>
          )}
          {notice && (
            <div className="kb-notice" role="status">
              {notice}
              <button aria-label="关闭提示" onClick={() => setNotice('')}>
                ×
              </button>
            </div>
          )}
          {tab === 'content' &&
            (all && tagProposalId ? (
              tagDetail.data ? (
                <KnowledgeTagReviewDetail
                  key={tagProposalId}
                  api={api}
                  identity={identity}
                  now={now}
                  onChanged={refresh}
                  onSubmitted={selectTagReview}
                  proposal={tagDetail.data.proposal}
                />
              ) : (
                <div className="kb-empty">
                  {tagDetail.loading ? (
                    <p role="status">正在读取标签提议…</p>
                  ) : (
                    <p role="alert">
                      {tagDetail.error}{' '}
                      <button className="text-button" onClick={refresh}>
                        重试
                      </button>
                    </p>
                  )}
                </div>
              )
            ) : simple && reviewId ? (
              review ? (
                <KnowledgeReviewDetail
                  key={review.id + review.head_id}
                  api={api}
                  merge={review}
                  identity={identity}
                  revision={revision}
                  now={now}
                  requestedHead={reviewHead}
                  onChanged={refresh}
                  onCollaborate={collaborateOnReview}
                  onOpenCurrent={() => selectReview(review.id, review.head_id, review.branch_id)}
                  onIssue={openIssue}
                  onReadDocument={(id) => selectDocument(id, 'main')}
                  onWithdrawn={(id, bid) => {
                    selectDocument(id, bid, 'all');
                    setNotice('已撤回到我的草稿。');
                  }}
                  onResubmitted={finishSubmission}
                />
              ) : (
                <div className="kb-empty">
                  <p role="status">
                    {loadingMerges ? '正在读取审核…' : reviewError || '无法打开该审核，可能已关闭或不可访问。'}
                  </p>
                  {reviewError && (
                    <button className="text-button" onClick={refresh}>
                      重试
                    </button>
                  )}
                </div>
              )
            ) : doc && !publishedFromBranch ? (
              <KnowledgeArticle
                api={api}
                identity={identity}
                doc={doc}
                branch={branch}
                navigation={navigation}
                historical={historical}
                publicReview={publicReview}
                shareDocument={shareDocument}
                openIssue={openIssue}
                openTab={openTab}
                edit={() => setEditor({ document: doc })}
                remove={() => setRemoving(true)}
              />
            ) : (
              <div className="kb-empty">
                {loadingDoc || publishedFromBranch ? (
                  <p role="status">正在读取文档…</p>
                ) : (
                  !error && <p>选择一篇文档开始阅读。</p>
                )}
              </div>
            ))}
          {tab === 'issues' && (
            <KnowledgeIssues
              api={api}
              writable={canWrite}
              revision={revision}
              selectedId={issueId}
              onChanged={refresh}
            />
          )}
          {tab === 'branches' && (
            <KnowledgeBranches
              api={api}
              actorId={identity.id}
              branches={branches}
              branchId={branchId}
              writable={canWrite}
              revision={revision}
              now={now}
              onBranch={selectBranch}
              onChanged={refresh}
              onNew={() => setNewBranch(true)}
              onIssue={() => openTab('issues')}
              onReview={(merge) => selectReview(merge.id, merge.head_id, merge.branch_id)}
            />
          )}
          {tab === 'history' && <KnowledgeHistory key={branchId + revision} api={api} branchId={branchId} />}
        </div>
        {tab === 'content' &&
          !reviewId &&
          !tagProposalId &&
          doc &&
          !publishedFromBranch &&
          branch &&
          documentWritable && (
            <KnowledgeReviewBar
              key={branchId + doc.id}
              api={api}
              branch={branch}
              document={doc}
              actorId={identity.id}
              now={now}
              publishDirectly={publishDirectly}
              merge={merges.find((m) => m.branch_id === branchId && m.state === 'open')}
              onSubmitted={finishSubmission}
              onMerged={() => selectPublishedDocument(doc.document_id)}
              onChanged={refresh}
              onBranches={() => openTab('branches')}
            />
          )}
      </section>

      {help && <KnowledgeHelp root={workspace} writable={canWrite} close={() => setHelp(false)} />}
      {newBranch && (
        <KnowledgeBranchForm
          api={api}
          close={() => setNewBranch(false)}
          done={(id) => {
            setNewBranch(false);
            selectBranch(id);
            refresh();
          }}
        />
      )}
      {editor && editorBranch && (
        <KnowledgeEditor
          api={api}
          identity={identity}
          branch={editorBranch}
          document={editor.document}
          categories={[...tags.values()].map(({ tag }) => tag)}
          simple={simple}
          close={() => setEditor(null)}
          done={(id, bid) => {
            setEditor(null);
            selectDocument(id, bid, simple ? 'all' : 'branch');
            if (simple) setNotice('草稿已保存。');
            refresh();
          }}
        />
      )}
      {tagPicker && (
        <Modal title="标签筛选" onClose={closeTagPicker}>
          <div className="tag-catalog-dialog kb-tag-picker">
            <TagCatalog
              query={tagQuery}
              onQuery={setTagQuery}
              items={[...tags.values()]
                .map(({ tag }) => tag)
                .filter((tag) =>
                  (tag.name + ' ' + tag.definition)
                    .normalize('NFKC')
                    .toLocaleLowerCase()
                    .includes(tagQuery.normalize('NFKC').trim().toLocaleLowerCase()),
                )
                .map((tag) => ({ ...tag, description: tag.definition || '暂无标签解释' }))}
              loading={listLoading}
              selectedIds={category ? [category] : []}
              searchPlaceholder="搜索标签名称或解释"
              onSelect={(id) => {
                selectTag(id);
                closeTagPicker();
              }}
              onInspect={inspectTag}
              feedback={
                tagError && (
                  <p role="alert" className="form-error">
                    {tagError}
                  </p>
                )
              }
              onCreate={
                canWrite
                  ? () => {
                      closeTagPicker();
                      setNewCategory(true);
                    }
                  : undefined
              }
              createLabel="＋ 新建标签"
            />
          </div>
        </Modal>
      )}
      {newCategory && (
        <KnowledgeCategoryEditor
          api={api}
          branchId={simple ? 'main' : branchId}
          startCreating
          initialName={tagQuery}
          close={() => setNewCategory(false)}
          done={(tag, proposalId) => {
            setNewCategory(false);
            tagEdited(tag, proposalId);
          }}
        />
      )}
      {categoryPanel && (
        <KnowledgeCategoryDrawer
          key={categoryPanel.tag.id}
          api={api}
          category={categoryPanel.tag}
          branchId={categoryPanel.branchId}
          identity={identity}
          close={() => setCategoryPanel(null)}
          onChanged={tagEdited}
          onIssue={openIssue}
        />
      )}
      {removing && doc && branch && (
        <RemoveDocument
          api={api}
          branch={branch}
          document={doc}
          close={() => setRemoving(false)}
          done={() => {
            setRemoving(false);
            navigate({ documentId: null }, 'replace');
            refresh();
          }}
        />
      )}
    </main>
  );
}
