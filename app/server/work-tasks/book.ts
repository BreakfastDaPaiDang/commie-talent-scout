import { monthStartInBeijing } from '../../rules/task-book.ts';
import type { ServiceContext } from './context.ts';

export type CompletionCounts = { month: number; total: number; p0: number; p1: number };

// Keep the book's personal scope separate from the shared HTTP/MCP list scopes.
// A direct link may point to a completed task or one owned by another member.
export function bookScope(actorId: string, selected?: string) {
  return {
    sql: `((t.status='open' AND (t.owner_id IS NULL OR t.owner_id=?))
       OR (t.status IN ('expired','cancelled') AND (t.owner_id=? OR t.created_by=?))
       OR t.id=?)`,
    args: [actorId, actorId, actorId, selected ?? null],
  };
}

// Same eligibility as personalTaskCompletions, independent of search and pagination.
export function completionCounts(context: ServiceContext, at = Date.now()) {
  return context.stmt(
    `WITH completed AS (
    SELECT t.priority, julianday(t.completed_at) >= julianday(?) in_month
    FROM work_tasks t LEFT JOIN archives ar ON ar.id=t.archive_id
    WHERE t.owner_id=? AND t.status='completed' AND julianday(t.completed_at)<=julianday(?)
      AND (t.archive_id IS NULL OR (ar.id IS NOT NULL AND (ar.deleted=0 OR ?='admin')))
  )
  SELECT count(*) total, count(*) FILTER (WHERE in_month) month,
    count(*) FILTER (WHERE in_month AND priority='P0') p0,
    count(*) FILTER (WHERE in_month AND priority='P1') p1 FROM completed`,
    new Date(monthStartInBeijing(at)).toISOString(),
    context.actor.id,
    new Date(at).toISOString(),
    context.actor.role,
  );
}
