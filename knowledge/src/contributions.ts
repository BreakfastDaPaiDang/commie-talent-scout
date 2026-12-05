// Only accepted shared versions leave the knowledge service. Drafts and individual scopes stay here.
export async function acceptedContributions(db: D1Database, account: string | null, asOf: string) {
  const shared = `(NOT EXISTS (SELECT 1 FROM kw_version_scopes s WHERE s.version_id=v.id)
    OR EXISTS (SELECT 1 FROM kw_version_scopes s WHERE s.version_id=v.id AND s.scope_id IN ('org','hr')))`;
  const accepted = await db.prepare(`SELECT m.author_id account, v.document_id, v.id version_id, v.title, min(c.created_at) at
    FROM kw_commits c JOIN kw_changes ch ON ch.commit_id=c.id JOIN kw_versions v ON v.id=ch.after_id
    JOIN kw_merges m ON m.head_id=c.merge_parent_id AND m.state='merged'
    WHERE c.branch_id='main' AND c.created_at >= '2026-10-31T16:00:00.000Z' AND c.created_at<=?
      AND (? IS NULL OR m.author_id=?) AND v.deleted=0 AND ${shared}
    GROUP BY v.id ORDER BY at,version_id`).bind(asOf,account,account).all<{
      account: string; document_id: string; version_id: string; title: string; at: string;
    }>();
  const pending = await db.prepare(`SELECT count(*) n FROM kw_merges m JOIN kw_changes ch ON ch.commit_id=m.head_id
    JOIN kw_versions v ON v.id=ch.after_id WHERE m.state='open' AND m.created_at<=? AND ${shared}
    AND (m.expires_at IS NULL OR m.expires_at>?) AND
      (SELECT count(*) FROM kw_approvals a WHERE a.merge_id=m.id AND a.head_id=m.head_id)<3`).bind(asOf,asOf).first<number>('n');
  const adopted = await db.prepare(`SELECT count(DISTINCT v.id) n FROM kw_commits c JOIN kw_changes ch ON ch.commit_id=c.id
    JOIN kw_versions v ON v.id=ch.after_id WHERE c.branch_id='main' AND c.merge_parent_id IS NOT NULL AND v.deleted=0
    AND strftime('%Y-%m',c.created_at,'+8 hours')=strftime('%Y-%m',?,'+8 hours') AND c.created_at<=? AND ${shared}`)
    .bind(asOf,asOf).first<number>('n');
  return {accepted:accepted.results, pending:pending ?? 0, adopted:adopted ?? 0};
}
