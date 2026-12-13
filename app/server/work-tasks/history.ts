import { Failure } from "../types.ts";
import { Archives } from "../archives.ts";
import type { ServiceContext } from './context.ts';
import { referenceLookup, type TaskReference } from './references.ts';
import { getTask } from './records.ts';
import { workTaskHistoryInput } from './inputs.ts';
import { type Row, type CommentRow, type CommentVersionRow } from './model.ts';
export async function presentTaskComments(context: ServiceContext, task: Row, rows: CommentRow[]) {
  if (!rows.length) return [];
  const versionRows = await context.stmt(`SELECT * FROM work_task_comment_versions WHERE comment_id IN (${rows.map(() => '?').join(',')}) ORDER BY comment_id,version`, ...rows.map(r => r.id)).all<CommentVersionRow>();
  const versionsByComment = new Map<string, CommentVersionRow[]>();
  for (const version of versionRows.results) {
    const list = versionsByComment.get(version.comment_id) ?? [];
    list.push(version);
    versionsByComment.set(version.comment_id, list);
  }
  const refsByRow = new Map<CommentRow | CommentVersionRow, TaskReference[]>();
  for (const row of [...rows, ...versionRows.results]) {
    refsByRow.set(row, JSON.parse(row.references_json || '[]'));
  }
  const resolve = await referenceLookup(context, task, [...refsByRow.values()].flat());
  const result = [];
  for (const row of rows) {
    const refs = refsByRow.get(row)!;
    const visible = resolve(refs);
    const canSeeDeleted = !row.deleted_at || row.author_id === context.actor.id || context.actor.role === 'admin';
    const history = [];
    for (const version of versionsByComment.get(row.id) ?? []) {
      const versionRefs = refsByRow.get(version)!;
      const visibleVersionRefs = resolve(versionRefs);
      history.push({
        version: version.version,
        body: canSeeDeleted ? version.body : null,
        deleted: !!version.deleted_at,
        deleted_at: version.deleted_at,
        references: visibleVersionRefs,
        references_restricted: visibleVersionRefs.length !== versionRefs.length,
        actor_id: version.actor_id,
        source: version.source,
        created_at: version.created_at
      });
    }
    result.push({
      id: row.id,
      task_id: row.task_id,
      author_id: row.author_id,
      author_name: row.author_name,
      body: canSeeDeleted ? row.body : null,
      references: visible,
      references_restricted: visible.length !== refs.length,
      history,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted: !!row.deleted_at,
      deleted_at: row.deleted_at,
      version: row.version
    });
  }
  return result;
}
export async function readTaskHistory(context: ServiceContext, input: unknown) {
  const a = workTaskHistoryInput.parse(input),
    task = await getTask(context, a.id);
  if (task.archive_id) await new Archives(context.env, context.actor, context.source).get(task.archive_id);
  return readAuthorizedHistory(context, task, a);
}

// The standalone history endpoint and detail endpoint each verify archive access first.
export async function readAuthorizedHistory(context: ServiceContext, task: Row, input: {section: 'comments' | 'events'; cursor?: string; limit?: number}) {
  const a = workTaskHistoryInput.parse({ ...input, id: task.id });
  let before = Number.MAX_SAFE_INTEGER;
  if (a.cursor) {
    try {
      const c = JSON.parse(atob(a.cursor));
      if (c.id !== a.id || c.section !== a.section || !Number.isSafeInteger(c.before) || c.before < 1) throw new Error();
      before = c.before;
    } catch {
      throw new Failure(400, 'INVALID_CURSOR', '历史分页位置无效，请从该任务首批重新读取');
    }
  }
  const comments = a.section === 'comments';
  const rows = await context.stmt(comments ? 'SELECT c.rowid position,c.*, (SELECT name FROM members WHERE id=c.author_id) author_name FROM work_task_comments c WHERE c.task_id=? AND c.rowid<? ORDER BY c.rowid DESC LIMIT ?' : 'SELECT e.rowid position,e.id,e.actor_id,(SELECT name FROM members WHERE id=e.actor_id) actor_name,e.source,e.kind,e.before_json,e.after_json,e.reason,e.created_at FROM work_task_events e WHERE e.task_id=? AND e.rowid<? ORDER BY e.rowid DESC LIMIT ?', a.id, before, a.limit + 1).all<Record<string, unknown> & {
    position: number;
  }>();
  const page = rows.results.slice(0, a.limit),
    next_cursor = rows.results.length > a.limit ? btoa(JSON.stringify({
      id: a.id,
      section: a.section,
      before: page.at(-1)!.position
    })) : null;
  const items = comments
    ? await presentTaskComments(context, task, page as unknown as CommentRow[])
    : await presentTaskEvents(context, task, page);
  return { section: a.section, items, next_cursor };
}

async function presentTaskEvents(context: ServiceContext, task: Row, page: Record<string, unknown>[]) {
  const events = page.map(({ position, ...event }) => {
    const refs: TaskReference[] = [];
    for (const field of ['before_json', 'after_json']) {
      if (!event[field]) continue;
      const snapshot = JSON.parse(String(event[field]));
      refs.push(...(snapshot.result_references ?? []));
      delete snapshot.result_references;
      event[field] = JSON.stringify(snapshot);
    }
    return { event, refs };
  });
  const resolve = await referenceLookup(context, task, events.flatMap(e => e.refs));
  return events.map(({ event, refs }) => {
    const references = resolve(refs);
    return { ...event, references, references_restricted: references.length !== refs.length };
  });
}
