import type { ReactNode } from 'react';
import type { KnowledgeBranch } from '../../shared/knowledge';
import { Icon } from '../icons';
import { KnowledgeDocumentBody } from './KnowledgeDocumentBody';
import { KnowledgeAvatar } from '../KnowledgeDocumentActivity';
import { KnowledgeVersionBody } from '../KnowledgeHistoryDetails';
import type { KnowledgeApi, KnowledgeIdentity, KnowledgeVersion } from '../../shared/knowledge';
import { TagChip } from '../TagCatalog';
import { KnowledgeDocumentScopes } from './KnowledgeDocumentScopes';
import { type useKnowledgeNavigation, type Tab } from './navigation';
import { Byline } from './KnowledgeEntries';
import { tagsFor } from './indexModel';

export function KnowledgeArticle({
  api,
  identity,
  doc,
  branch,
  navigation,
  historical,
  publicReview,
  shareDocument,
  openIssue,
  openTab,
  edit,
  remove,
}: {
  api: KnowledgeApi;
  identity: KnowledgeIdentity;
  doc: KnowledgeVersion;
  branch?: KnowledgeBranch;
  navigation: ReturnType<typeof useKnowledgeNavigation>;
  historical: boolean;
  publicReview: boolean;
  shareDocument: ReactNode;
  openIssue: (id: string) => void;
  openTab: (tab: Tab) => void;
  edit: () => void;
  remove: () => void;
}) {
  const { branchId, versionId, mode } = navigation;
  const simple = mode === 'simple';
  const canWrite = identity.can_write;
  const documentWritable = canWrite && versionId === null;
  const documentTags = tagsFor(doc);
  const documentState = historical
    ? '历史版本'
    : branchId === 'main'
      ? '已入库'
      : branch?.visibility === 'private'
        ? '我的草稿'
        : versionId && publicReview
          ? '公开审核'
          : branch?.state === 'merged'
            ? '已合入的分支版本'
            : '分支中的修改';
  const editable = branch?.state === 'open' && (branch.id === 'main' || branch.owner_id === identity.id);
  return (
    <article className="kb-article">
      {simple ? (
        <header className="kb-reading-header">
          <div className="kb-article-title">
            <h1>{doc.title}</h1>
            <span className={'kb-reading-status' + (branchId === 'main' && !historical ? ' is-adopted' : '')}>
              {documentState}
            </span>
          </div>
          <div className="kb-reading-details">
            <p className="kb-reading-byline">
              <KnowledgeAvatar id={doc.author_id} name={doc.author_name} identity={identity} size="tiny" />
              <Byline name={doc.author_name} at={doc.created_at} />
            </p>
            {!!documentTags.length && (
              <div className="kb-document-tags" aria-label="文档标签">
                {documentTags.map((tag) => (
                  <TagChip key={tag.id} tag={tag} />
                ))}
              </div>
            )}
            {(shareDocument || (documentWritable && editable)) && (
              <div className="kb-reading-actions">
                {shareDocument}
                {documentWritable && editable && (
                  <button data-kb-help="edit" className="button quiet" onClick={edit}>
                    <Icon name="edit" size={16} />
                    {branch?.visibility === 'private' ? '编辑草稿' : '建议修改'}
                  </button>
                )}
              </div>
            )}
          </div>
        </header>
      ) : (
        <>
          <div className="kb-article-title">
            <h1>{doc.title}</h1>
          </div>
          <p className="kb-article-meta">
            {documentState}
            {branch && ' · ' + branch.name}
            <span>{doc.author_name}</span>
          </p>
        </>
      )}
      <KnowledgeDocumentScopes version={doc} />
      {historical ? (
        <KnowledgeVersionBody version={doc} />
      ) : (
        <KnowledgeDocumentBody
          key={branchId + doc.id}
          api={api}
          document={doc}
          branchId={branchId}
          writable={documentWritable}
          identity={identity}
          onIssue={openIssue}
          footer={
            !simple && (
              <div className="kb-document-actions">
                <div>
                  {canWrite && (
                    <button data-kb-help="issues" className="text-button" onClick={() => openTab('issues')}>
                      议题
                    </button>
                  )}
                  <button data-kb-help="history" className="text-button" onClick={() => openTab('history')}>
                    历史版本
                  </button>
                </div>
                {documentWritable && editable && (
                  <button data-kb-help="edit" className="button" onClick={edit}>
                    <Icon name="edit" size={18} />
                    在分支中修改
                  </button>
                )}
                {documentWritable && branchId !== 'main' && editable && (
                  <button data-kb-help="remove" className="text-button" onClick={remove}>
                    移除文档
                  </button>
                )}
              </div>
            )
          }
        />
      )}
    </article>
  );
}
