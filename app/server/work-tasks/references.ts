import {referenceVisibility} from '../reference-visibility.ts';
import { Failure } from "../types.ts";
import type { ServiceContext } from './context.ts';
import { type Row } from './model.ts';
export function referenceGuard(context: ServiceContext, key: string, task: Row, references: ReadonlyArray<{
  observation_id: string;
  content_version: number;
}>) {
  if (!references.length) return null;
  const visibility = referenceVisibility(context.actor);
  return context.stmt(`INSERT INTO mutation_guards VALUES(?,CASE WHEN ? IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM json_each(?) r WHERE NOT EXISTS(
        SELECT 1 FROM observations o
        JOIN archives ar ON ar.id=o.archive_id
        JOIN observation_versions ov ON ov.observation_id=o.id AND ov.version=json_extract(r.value,'$.content_version')
        WHERE o.id=json_extract(r.value,'$.observation_id') AND o.archive_id=?
          AND ${visibility.sql}
      )
    ) THEN 1 ELSE 0 END)`, key, task.archive_id, JSON.stringify(references), task.archive_id, ...visibility.args);
}
export type TaskReference = { observation_id: string; content_version: number };
type ResolvedReference = TaskReference & { archive_id: string };
const referenceKey = (r: TaskReference) => r.observation_id + ':' + r.content_version;

// A lookup belongs to one archive and one reader. Project the filtered results back
// onto each original list to preserve order, duplicates and its own restricted flag.
export async function referenceLookup(context: ServiceContext, task: Row, references: readonly TaskReference[]) {
  const visible = new Map<string, ResolvedReference>();
  if (task.archive_id && references.length) {
    const unique = new Map(references.map(r => [referenceKey(r), [r.observation_id, r.content_version]]));
    const visibility = referenceVisibility(context.actor);
    const rows = await context.stmt(`SELECT o.id observation_id, o.archive_id, ov.version content_version
      FROM json_each(?) ref JOIN observations o ON o.id=json_extract(ref.value,'$[0]')
      JOIN archives ar ON ar.id=o.archive_id
      JOIN observation_versions ov ON ov.observation_id=o.id AND ov.version=json_extract(ref.value,'$[1]')
      WHERE o.archive_id=? AND ${visibility.sql}`,
      JSON.stringify([...unique.values()]), task.archive_id, ...visibility.args).all<ResolvedReference>();
    for (const row of rows.results) visible.set(referenceKey(row), { ...row });
  }
  return (refs: readonly TaskReference[]) => refs.flatMap(ref => {
    const row = visible.get(referenceKey(ref));
    return row ? [row] : [];
  });
}

export async function validateReferences(context: ServiceContext, task: Row, references: readonly TaskReference[]) {
  if (!references.length) return;
  if (!task.archive_id) throw new Failure(400, 'TASK_ARCHIVE_REQUIRED', '未关联档案的任务不能引用观察');
  const resolve = await referenceLookup(context, task, references);
  if (resolve(references).length !== references.length)
    throw new Failure(403, 'REFERENCE_NOT_VISIBLE', '引用的观察不属于关联档案或当前不可见，未保存此次操作');
}
