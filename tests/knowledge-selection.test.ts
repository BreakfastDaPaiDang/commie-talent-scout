import test from 'node:test';
import assert from 'node:assert/strict';
import { firstSelection } from '../app/ui/knowledge/firstSelection.ts';

test('knowledge index prefers draft documents, draft tags, reviews, tag votes, then published documents', () => {
  const document = { document_id: 'published' };
  const draft = { document_id: 'draft', branch_id: 'private' };
  const tag = { id: 'tag' };
  const review = { id: 'candidate', head_id: 'fixed', branch_id: 'shared' };
  const vote = { id: 'ballot' };
  assert.deepEqual(firstSelection(true, document, draft, tag, review, vote, 'main'), {
    documentId: 'draft',
    branchId: 'private',
  });
  assert.deepEqual(firstSelection(true, document, undefined, tag, review, vote, 'main'), {
    tagProposalId: 'tag',
    branchId: 'main',
  });
  assert.deepEqual(firstSelection(true, document, undefined, undefined, review, vote, 'main'), {
    reviewId: 'candidate',
    reviewHead: 'fixed',
    branchId: 'shared',
  });
  assert.deepEqual(firstSelection(true, document, undefined, undefined, undefined, vote, 'main'), {
    tagProposalId: 'ballot',
    branchId: 'main',
  });
  assert.deepEqual(firstSelection(true, document, undefined, undefined, undefined, undefined, 'main'), {
    documentId: 'published',
    branchId: 'main',
  });
  assert.deepEqual(firstSelection(false, document, draft, tag, review, vote, 'other'), {
    documentId: 'published',
    branchId: 'other',
  });
  assert.equal(firstSelection(false, undefined, draft, tag, review, vote, 'main'), undefined);
});
