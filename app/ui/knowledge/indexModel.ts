import { useEffect } from 'react';
import type { KnowledgeVersion } from '../../shared/knowledge';
import { votingClosed } from '../KnowledgeReview';
import type { useKnowledgeData } from './data';
import type { useKnowledgeNavigation } from './navigation';
import { firstSelection } from './firstSelection';

type Navigation = ReturnType<typeof useKnowledgeNavigation>;
type Data = ReturnType<typeof useKnowledgeData>;

export function tagsFor(version: KnowledgeVersion) {
  return (
    version.tags ??
    (version.category_id && version.category_name ? [{ id: version.category_id, name: version.category_name }] : [])
  );
}

export function knowledgeIndex(data: Data, navigation: Navigation, all: boolean, actorId: string, now: number) {
  const { scope, branchId } = navigation;
  const { merges, search, tagQueue, category, reviewMatches, list, drafts, loadingMerges, reviewError } = data;
  const activeReviews = merges
    .filter(
      (merge) =>
        merge.state === 'open' &&
        ((!merge.expired && (!votingClosed(merge, now) || merge.approval_count >= 3)) ||
          (merge.author_id === actorId && (merge.changes?.length ?? 0) > 1)),
    )
    .sort((a, b) => (a.expires_at ?? '').localeCompare(b.expires_at ?? '') || a.id.localeCompare(b.id));
  const term = search.toLowerCase();
  const tagDrafts = (tagQueue.data?.drafts ?? []).filter(
    (p) =>
      p.draft &&
      (!category || p.category_id === category) &&
      [p.draft.name, p.draft.definition].some((value) => value.toLowerCase().includes(term)),
  );
  const visibleTagReviews = (tagQueue.data?.proposals ?? []).filter(
    (proposal) =>
      Date.parse(proposal.expires_at) > now &&
      (!category || proposal.category_id === category) &&
      [proposal.name, proposal.definition].some((value) => value.toLowerCase().includes(term)),
  );
  const visibleReviews = reviewMatches
    ? activeReviews.filter((merge) => {
        const changes = merge.changes ?? [];
        if (category && !changes.some((change) => change.tags.some((tag) => tag.id === category))) return false;
        if (!term) return true;
        // A site build may reach readers before the knowledge worker's search projection.
        return (
          merge.matches_search ??
          [
            merge.title,
            merge.reason,
            ...changes.flatMap((change) => [change.title, ...change.tags.map((tag) => tag.name)]),
          ].some((value) => value.toLowerCase().includes(term))
        );
      })
    : [];
  const tags = new Map(
    list.categories.map((tag) => [
      tag.id,
      { tag, branchId: tag.branch_id ?? (scope === 'branch' ? branchId : 'main') },
    ]),
  );
  if (all) {
    for (const tag of drafts.categories) {
      if (!tags.has(tag.id)) {
        const source =
          tag.branch_id ?? drafts.items.find((item) => tagsFor(item).some((entry) => entry.id === tag.id))?.branch_id;
        tags.set(tag.id, { tag, branchId: source ?? 'main' });
      }
    }
    for (const merge of activeReviews) {
      for (const change of merge.changes ?? []) {
        for (const tag of change.tags) {
          if (!tags.has(tag.id))
            tags.set(tag.id, {
              tag: { ...tag, definition: '', count: 0, version: 0, updated_at: merge.updated_at },
              branchId: merge.branch_id,
            });
        }
      }
    }
  }
  const listLoading =
    list.loading || (all && (drafts.loading || loadingMerges || (!reviewMatches && !reviewError) || tagQueue.loading));
  const listError = list.error || (all && (drafts.error || reviewError || tagQueue.error));
  const noDocuments =
    !list.items.length &&
    (!all || (!drafts.items.length && !tagDrafts.length && !visibleReviews.length && !visibleTagReviews.length));
  return { tags, activeReviews, tagDrafts, visibleReviews, visibleTagReviews, listLoading, listError, noDocuments };
}

export function useFirstSelection(
  navigation: Navigation,
  data: Data,
  index: ReturnType<typeof knowledgeIndex>,
  all: boolean,
) {
  const { tab, documentId, reviewId, tagProposalId, mode, branchId, navigate } = navigation;
  const { listLoading, tagDrafts, visibleReviews, visibleTagReviews } = index;
  const simple = mode === 'simple';
  const document = data.list.items[0],
    draft = data.drafts.items[0],
    tagDraft = tagDrafts[0];
  const review = visibleReviews[0],
    tagReview = visibleTagReviews[0];
  useEffect(() => {
    if (tab !== 'content' || documentId || reviewId || tagProposalId || listLoading) return;
    const desktop = window.matchMedia('(min-width: 701px)');
    function openFirst() {
      if (simple && !desktop.matches) return;
      const target = firstSelection(all, document, draft, tagDraft, review, tagReview, branchId);
      if (target) navigate(target, 'replace');
    }
    openFirst();
    desktop.addEventListener('change', openFirst);
    return () => desktop.removeEventListener('change', openFirst);
  }, [
    simple,
    tab,
    documentId,
    reviewId,
    tagProposalId,
    listLoading,
    branchId,
    all,
    document,
    draft,
    tagDraft,
    review,
    tagReview,
    navigate,
  ]);
}
