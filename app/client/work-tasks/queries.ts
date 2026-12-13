import { monthStartInBeijing } from '../../rules/task-book';
import type { Member } from '../api';
import type { Task, ArchivePreview } from '../../shared/work-tasks';
import { readPage, tasksPath } from '../navigation/page-requests';

export type ClosedRange = '30' | '90' | 'all';
type CompletionCounts = { total: number; month: number; p0: number; p1: number };
type Listing = { tasks: Task[]; completions?: CompletionCounts };
type TaskPage = Listing & { next_offset?: number | null; previews?: Record<string, ArchivePreview> };

export async function fetchTaskList(
  actor: Member,
  range: ClosedRange | 'book',
  signal: AbortSignal,
  query = '',
  firstPage?: (page: Listing) => void,
): Promise<Listing> {
  const tasks = new Map<string, Task>();
  const book = range === 'book';
  const since =
    book || range === 'all'
      ? undefined
      : new Date(Math.min(monthStartInBeijing(), Date.now() - Number(range) * 86400000)).toISOString();
  const selected = new URLSearchParams(location.search).get('task');
  let offset: number | null = 0,
    completions: CompletionCounts | undefined;
  while (offset !== null) {
    const page: TaskPage = await readPage<TaskPage>(
      tasksPath(book, offset, query, selected, since),
      signal,
      book && !offset && !query ? actor : undefined,
      book && !query,
    );
    signal.throwIfAborted();
    for (const task of page.tasks) {
      const preview = task.archive_id && page.previews?.[task.archive_id];
      tasks.set(task.id, preview ? { ...task, archive_preview: preview } : task);
    }
    if (offset === 0) {
      completions = page.completions;
      if (page.next_offset != null) firstPage?.({ tasks: [...tasks.values()], completions });
    }
    if (page.next_offset != null && page.next_offset <= offset) throw new Error('任务分页位置无效，请刷新重试');
    offset = page.next_offset ?? null;
  }
  return { tasks: [...tasks.values()], completions };
}
