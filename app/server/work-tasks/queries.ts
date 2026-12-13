import { followUpTaskSql } from "../follow-up-tasks.ts";
import { WorkTaskLabels } from "../work-task-labels.ts";
import { taskLabelKey, taskLabelKeys, taskLabelDisplay } from "../../rules/task-labels.ts";
import { taskOverdue } from "../../rules/task-notifications.ts";
import { assertAdmin } from "../credentials.ts";
import { now } from "../types.ts";
import { pushCandidates, pushStage, preferenceMatchesSql, type PushableTaskKind } from "../../rules/task-preferences.ts";
import { currentMembers, observationSummary } from "../archive-presentation.ts";
import { tagSummarySql } from "../tag-state.ts";
import { isMemberArchive, archiveDisplayStatus, archivePath } from "../../rules/archive-states.ts";
import { taskDeliveryReady, taskRequiresObservation } from "../../rules/task-delivery.ts";
import { Archives } from "../archives.ts";
import type { ServiceContext } from './context.ts';
import {referenceVisibility} from '../reference-visibility.ts';
import { referenceLookup, type TaskReference } from './references.ts';
import { getTask, taskRoundStartedSql, ownerRoundObservationSql } from './records.ts';
import { readAuthorizedHistory } from './history.ts';
import { readReviewRecognition } from './recognition.ts';
import { MemberRemovalReview } from '../member-removal-review.ts';
import { removalReviewRule } from '../../shared/member-removal-review.ts';
import { workTaskListInput } from './inputs.ts';
import { type Row } from './model.ts';
import { bookScope, completionCounts, type CompletionCounts } from './book.ts';

const closedAtSql = `CASE WHEN t.status='open' THEN NULL ELSE COALESCE(
        (SELECT max(e.created_at) FROM work_task_events e WHERE e.task_id=t.id AND e.kind IN ('task.completed','task.cancelled','task.expired','completed','cancelled','expired')),
        t.completed_at
      ) END`;

export async function listTasks(context: ServiceContext, input: unknown = {}, workspace?: { view: 'book'; selected?: string } | { view: 'hall'; since: string }) {
  const a = workTaskListInput.parse(input);
  if (a.scope === 'admin') assertAdmin(context.actor);
  const where = a.state === 'open' ? ["t.status='open'"] : a.state === 'closed' ? ["t.status<>'open'"] : [],
    args: unknown[] = [];
  where.push('(t.archive_id IS NULL OR ar.id IS NOT NULL)');
  const book = workspace?.view === 'book';
  if (book) {
    const scope = bookScope(context.actor.id, workspace.selected);
    where.push(scope.sql);
    args.push(...scope.args);
  } else if (workspace?.view === 'hall') {
    // Include recent updates for the monthly counters even if the closure predates the range.
    where.push(`(t.status='open' OR julianday(t.updated_at)>=julianday(?) OR julianday(${closedAtSql})>=julianday(?))`);
    args.push(workspace.since, workspace.since);
  }
  if (a.archive_id) {
    where.push('t.archive_id=?');
    args.push(a.archive_id);
  }
  if (a.labels.length) {
    const values = [...new Set(a.labels.flatMap(value => [taskLabelKey(value), taskLabelDisplay(value).toLowerCase()]))];
    where.push('EXISTS(SELECT 1 FROM json_each(t.labels_json) j WHERE lower(trim(j.value)) IN (SELECT value FROM json_each(?)))');
    args.push(JSON.stringify(values));
  }
  if (a.priority) {
    where.push('t.priority=?');
    args.push(a.priority);
  }
  if (a.query) {
    // Literal substring matching before LIMIT; wildcard characters stay literal.
    where.push("(instr(lower(t.title),lower(?))>0 OR instr(lower(t.purpose),lower(?))>0 OR instr(lower(t.delivery),lower(?))>0 OR instr(lower(ar.name),lower(?))>0)");
    args.push(a.query, a.query, a.query, a.query);
  }
  if (a.scope === 'mine') {
    where.push('t.owner_id=?');
    args.push(context.actor.id);
  }
  if (a.scope === 'recommended') {
    where.push(`(${preferenceMatchesSql('?')} AND t.owner_id IS NULL)`);
    args.push(context.actor.id);
  }
  const visibility = referenceVisibility(context.actor);
  // Filter and page IDs before computing previews and reading observation references.
  const page = context.stmt(`WITH page AS MATERIALIZED (
      SELECT t.id,t.archive_id FROM work_tasks t
      LEFT JOIN archives ar ON ar.id=t.archive_id AND (ar.deleted=0 OR ?='admin')
      WHERE ${where.join(' AND ')} ORDER BY t.priority,t.updated_at DESC,t.id LIMIT ? OFFSET ?
    ), previews AS MATERIALIZED (
      SELECT a.id,a.type,a.name,a.status,a.person_role,a.member_status,a.member_work_paused,
        a.closed,a.deleted,a.version,a.updated_at,${currentMembers},${observationSummary},${tagSummarySql} tag_summary_json
      FROM archives a WHERE a.id IN (SELECT archive_id FROM page)
    )
    SELECT t.*,
      (SELECT json_group_object(l.key,l.name) FROM json_each(t.labels_json) raw
       JOIN work_task_labels l ON l.key=lower(trim(raw.value))) label_names_json,
      (SELECT json_group_array(json_object('observation_id',r.id,'archive_id',r.archive_id,'content_version',r.version))
       FROM (
         SELECT o.id,o.archive_id,ov.version FROM json_each(t.result_references_json) ref
         JOIN observations o ON o.id=json_extract(ref.value,'$.observation_id') AND o.archive_id=ar.id
         JOIN observation_versions ov ON ov.observation_id=o.id AND ov.version=json_extract(ref.value,'$.content_version')
         WHERE ${visibility.sql} ORDER BY ref.key
       ) r) visible_result_references_json,
      ${followUpTaskSql} follow_up,${taskRoundStartedSql} round_started_at,${ownerRoundObservationSql} has_owner_round_observation,
      ${closedAtSql} closed_at,
      (SELECT name FROM members WHERE id=t.owner_id) owner_name,
      (SELECT version FROM members WHERE id=t.owner_id) owner_version,
      (SELECT name FROM members WHERE id=t.initiator_id) initiator_name,
      (SELECT version FROM members WHERE id=t.initiator_id) initiator_version,
      ar.type archive_type,
      ar.name archive_name,
      ar.status archive_status,
      ar.person_role archive_person_role,
      CASE WHEN ar.member_work_paused=1 AND COALESCE(ar.member_status,'可接工作')='可接工作' THEN '暂不接工作' ELSE ar.member_status END archive_member_status,
      ar.closed archive_closed,
      ar.deleted archive_deleted,
      ar.version archive_version,
      ar.updated_at archive_updated_at,
      ar.observation_count archive_observation_count, ar.latest_observation archive_latest_observation,
      ar.members_json archive_members_json, ar.tag_summary_json
      FROM page JOIN work_tasks t ON t.id=page.id
      LEFT JOIN previews ar ON ar.id=t.archive_id
      ORDER BY t.priority,t.updated_at DESC,t.id`, context.actor.role, ...args, a.limit + 1, a.offset, context.actor.id, context.actor.role, ...visibility.args);
  const [rows, counts] = book && !a.offset && !a.query
    ? await context.env.DB.batch([page, completionCounts(context)]) as [D1Result, D1Result<CompletionCounts>]
    : [await page.all()];
  const next_offset = rows.results.length > a.limit ? a.offset + a.limit : null;
  const tasks = rows.results.slice(0, a.limit) as (Record<string, unknown> & {
    archive_id: string | null;
    archive_members_json?: string | null;
  })[];
  // Old imports may contain display names or keys requiring Unicode normalization
  // that SQLite's lower() cannot perform. Resolve only those misses in one fallback.
  const labelNames = new Map<string, string>();
  for (const task of tasks) {
    for (const [key, name] of Object.entries(JSON.parse(String(task.label_names_json)) as Record<string,string>))
      labelNames.set(key, name);
    delete task.label_names_json;
  }
  const missing = tasks.flatMap(task => taskLabelKeys(JSON.parse(String(task.labels_json ?? '[]'))))
    .filter(key => !labelNames.has(key) && taskLabelDisplay(key) === key);
  if (missing.length) {
    for (const [key, name] of await new WorkTaskLabels(context.env, context.actor).names(missing)) labelNames.set(key, name);
  }
  for (const task of tasks) {
    const labelKeys = taskLabelKeys(JSON.parse(String(task.labels_json ?? '[]')) as string[]);
    task.label_keys = labelKeys;
    task.labels = labelKeys.map(key => labelNames.get(key) ?? taskLabelDisplay(key));
    task.overdue = taskOverdue({
      status: String(task.status),
      deadline_at: String(task.deadline_at)
    }, now());
    task.initiator_name ??= task.initiator_kind === 'system' ? '系统' : '未知发起人';
    const visibleRefs = JSON.parse(String(task.visible_result_references_json)) as unknown[];
    task.result_references = visibleRefs;
    task.result_references_restricted = visibleRefs.length !== JSON.parse(String(task.result_references_json)).length;
    delete task.visible_result_references_json;
    delete task.result_references_json;
    const subject = {
      type: String(task.archive_type),
      status: String(task.archive_status),
      person_role: task.archive_person_role as 'external' | 'member' | null,
      member_status: task.archive_member_status as '可接工作' | '请假' | '失联' | null,
      closed: !!task.archive_closed,
      deleted: !!task.archive_deleted
    };
    task.requires_observation_reference = taskRequiresObservation(task);
    task.ready_to_submit = taskDeliveryReady(task, task.archive_id ? subject : null, !!task.has_owner_round_observation);
    delete task.has_owner_round_observation;
    if (task.archive_id && task.archive_name) {
      task.archive_preview = {
        id: task.archive_id,
        type: task.archive_type,
        name: task.archive_name,
        status: archiveDisplayStatus(subject),
        personnel_status: subject.status,
        person_role: isMemberArchive(subject) ? 'member' : 'external',
        url: `${context.env.APP_ORIGIN}${archivePath(subject)}?archive=${task.archive_id}`,
        version: task.archive_version,
        updated_at: task.archive_updated_at,
        observation_count: task.archive_observation_count ?? 0,
        latest_observation: task.archive_latest_observation ?? null,
        members: JSON.parse(task.archive_members_json ?? '[]'),
        tag_summary: JSON.parse(String(task.tag_summary_json))
      };
    }
    for (const key of ['archive_person_role', 'archive_member_status', 'archive_closed', 'archive_deleted']) delete task[key];
    delete task.tag_summary_json;
    delete task.archive_members_json;
    delete task.archive_type;
    delete task.archive_name;
    delete task.archive_status;
    delete task.archive_version;
    delete task.archive_updated_at;
    delete task.archive_observation_count;
    delete task.archive_latest_observation;
    delete task.labels_json;
  }
  if (a.scope === 'admin' && tasks.length) {
    const members = await candidateMembers(context);
    const at = now();
    for (const task of tasks) {
      const pushable = isPushableTask(task as unknown as Row);
      task.candidate_count = pushCandidates(pushable, members).length;
      task.push_stage = pushStage(pushable, at);
    }
  }
  return {
    tasks,
    ...(counts ? { completions: { ...counts.results[0] } } : {}),
    next_offset
  };
}
async function candidateMembers(context: ServiceContext) {
  const rows = await context.stmt(`SELECT m.id,m.name,m.frozen,p.all_work,p.kinds_json FROM members m LEFT JOIN member_work_preferences p ON p.member_id=m.id WHERE m.frozen=0 AND m.identity_kind='human' ORDER BY m.name,m.id`).all<{
    id: string;
    name: string;
    frozen: number;
    all_work: number | null;
    kinds_json: string | null;
  }>();
  return rows.results.map(r => ({
    id: r.id,
    name: r.name,
    frozen: !!r.frozen,
    preference: r.all_work === null ? null : {
      memberId: r.id,
      all: !!r.all_work,
      kinds: JSON.parse(r.kinds_json ?? '[]') as PushableTaskKind[]
    }
  }));
}
export function isPushableTask(task: Row) {
  return {
    id: task.id,
    kind: task.kind,
    open: task.status === 'open',
    ownerId: task.owner_id,
    createdAt: task.created_at
  };
}
export async function getTaskDetail(context: ServiceContext, id: string) {
  const task = await getTask(context, id);
  const archives = new Archives(context.env, context.actor, context.source);
  const archive = task.archive_id ? await archives.get(task.archive_id) : null;
  const resultRefs = JSON.parse(task.result_references_json ?? '[]') as TaskReference[];
  const labelKeys = taskLabelKeys(JSON.parse(task.labels_json ?? '[]') as string[]);
  const [resolve, initiator, labelNames, events, comments, recognition, removalReview] = await Promise.all([
    referenceLookup(context, task, resultRefs),
    context.stmt('SELECT name,version FROM members WHERE id=?', task.initiator_id).first<{ name: string; version: number }>(),
    new WorkTaskLabels(context.env, context.actor).names(labelKeys),
    readAuthorizedHistory(context, task, { section: 'events' }),
    readAuthorizedHistory(context, task, { section: 'comments' }),
    context.source === 'mcp' && task.kind === 'audit' && task.source === 'rule' && archive
      ? readReviewRecognition(context, id, archive.id, archives.url(archive)) : null,
    archive && task.automation_rule === removalReviewRule
      ? new MemberRemovalReview(context.env, context.actor, context.source).taskDetails(id, archive.id, archives.url(archive)) : null,
  ]);
  const visibleResultRefs = resolve(resultRefs);
  const safeTask = {
    ...task,
    requires_observation_reference: taskRequiresObservation(task),
    ready_to_submit: taskDeliveryReady(task, archive, !!task.has_owner_round_observation),
    label_keys: labelKeys,
    labels: labelKeys.map(key => labelNames.get(key) ?? taskLabelDisplay(key)),
    overdue: taskOverdue(task, now()),
    initiator_name: initiator?.name ?? (task.initiator_kind === 'system' ? '系统' : '未知发起人'),
    initiator_version: initiator && 'version' in initiator ? initiator.version : null,
    result_references: visibleResultRefs,
    result_references_restricted: visibleResultRefs.length !== resultRefs.length
  };
  delete safeTask.has_owner_round_observation;
  delete (safeTask as {
    result_references_json?: string;
    labels_json?: string;
  }).result_references_json;
  delete (safeTask as {
    labels_json?: string;
  }).labels_json;
  return {
    task: safeTask,
    events: events.items,
    comments: comments.items,
    events_next_cursor: events.next_cursor,
    comments_next_cursor: comments.next_cursor,
    ...(recognition ? { personnel_recognition: recognition } : {}),
    ...(removalReview ? { member_removal_review: removalReview } : {})
  };
}
