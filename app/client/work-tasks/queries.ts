import { monthStartInBeijing } from '../../rules/task-book';
import type { Member } from '../api';
import type { Task } from '../../shared/work-tasks';
import { readPage, tasksPath } from '../navigation/page-requests';

export type ClosedRange = '30' | '90' | 'all';
type CompletionCounts = { total: number; month: number; p0: number; p1: number };
type TaskPage = { tasks: Task[]; next_offset?: number | null; completions?: CompletionCounts };

export async function fetchTaskList(actor: Member, range: ClosedRange | 'book', signal: AbortSignal, query = '') {
  const tasks: Task[] = [];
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
    );
    signal.throwIfAborted();
    tasks.push(...page.tasks);
    if (!offset) completions = page.completions;
    offset = page.next_offset ?? null;
  }
  return { tasks, completions };
}
