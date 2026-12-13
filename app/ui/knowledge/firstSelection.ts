type DocumentItem = { document_id: string; branch_id?: string };
type Proposal = { id: string };
type Review = Proposal & { head_id: string; branch_id: string };

export function firstSelection(
  all: boolean,
  document: DocumentItem | undefined,
  draft: DocumentItem | undefined,
  tagDraft: Proposal | undefined,
  review: Review | undefined,
  tagReview: Proposal | undefined,
  branchId: string,
) {
  if (all) {
    if (draft) return { documentId: draft.document_id, branchId: draft.branch_id ?? branchId };
    if (tagDraft) return { tagProposalId: tagDraft.id, branchId: 'main' };
    if (review) return { reviewId: review.id, reviewHead: review.head_id, branchId: review.branch_id };
    if (tagReview) return { tagProposalId: tagReview.id, branchId: 'main' };
  }
  if (document) return { documentId: document.document_id, branchId: document.branch_id ?? branchId };
}
