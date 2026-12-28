import { type Member } from '../api';
import { Avatar } from '../Avatar';
import { avatarUrl } from '../AvatarEditor';
import { TaskRecommendationCard, TaskListRow } from '../../ui/TaskBook';
import { type Task } from '../../shared/work-tasks';
import { labels, displayDate, taskStage, remainingTime, taskActionTitle, taskCardCopy } from './presentation';
export function TaskIndexItem({
  task,
  actor,
  selected,
  onSelect,
  onDismiss,
  compact = false,
}: {
  compact?: boolean;
  task: Task;
  actor: Member;
  selected: boolean;
  onSelect: () => void;
  onDismiss?: () => void;
}) {
  const stage = taskStage(task),
    closed = stage === 'failed' || stage === 'cancelled';
  return (
    <TaskListRow
      compact={compact}
      stage={stage}
      {...(compact ? { title: taskActionTitle(task) } : taskCardHeading(task))}
      kind={task.labels?.[0] ?? labels[task.kind]}
      labels={task.labels}
      priority={task.priority ?? 'P2'}
      owner={task.owner_id ? <TaskOwner task={task} viewerId={actor.id} /> : undefined}
      deadline={displayDate(task.deadline_at)}
      remaining={remainingTime(task)}
      urgent={task.status === 'open' && Date.parse(task.deadline_at) - Date.now() < 86400000}
      selected={selected}
      onSelect={onSelect}
      onDismiss={closed ? onDismiss : undefined}
    />
  );
}
export function TaskRecommendation({
  listed,
  task,
  onSelect,
  onRefresh,
}: {
  listed: boolean;
  task: Task | null;
  onSelect: (id: string) => void;
  onRefresh?: () => void;
}) {
  const copy = task && taskCardCopy(task);
  return (
    <TaskRecommendationCard
      title={copy?.title}
      labels={task?.labels ?? (task ? [labels[task.kind]] : [])}
      subject={listed ? undefined : copy?.subject}
      deadline={!listed && task ? remainingTime(task) : undefined}
      purpose={task && task.purpose !== taskActionTitle(task) && task.purpose !== copy?.title ? task.purpose : undefined}
      portrait={
        task?.archive_preview ? (
          <Avatar
            name={task.archive_preview.name}
            type={task.archive_preview.type}
            size="small"
            src={avatarUrl('archive', task.archive_preview.id, task.archive_preview.version)}
          />
        ) : undefined
      }
      onSelect={() => task && onSelect(task.id)}
      onRefresh={onRefresh}
    />
  );
}
export function TaskInitiator({ task }: { task: Task }) {
  const name = task.initiator_name ?? '未知发起人';
  return (
    <span className="task-owner-value">
      {task.initiator_id && (
        <Avatar name={name} size="micro" src={avatarUrl('member', task.initiator_id, task.initiator_version ?? 0)} />
      )}{' '}
      {name}
    </span>
  );
}
export function taskCardHeading(task: Task) {
  const { title, subject } = taskCardCopy(task);
  const archive = task.archive_preview;
  const avatar = archive && (
    <Avatar
      name={archive.name}
      type={archive.type}
      size="micro"
      src={avatarUrl('archive', archive.id, archive.version)}
    />
  );
  return subject === undefined
    ? { title: <><span aria-hidden="true">{avatar}</span>{title}</> }
    : { title, subject: <>{avatar}{subject}</> };
}

export function TaskOwner({ task, viewerId }: { task: Task; viewerId: string }) {
  return (
    <>
      <Avatar
        name={task.owner_name ?? '任务负责人'}
        size="micro"
        src={task.owner_version && task.owner_id ? avatarUrl('member', task.owner_id, task.owner_version) : undefined}
      />
      {task.owner_id === viewerId ? '我' : (task.owner_name ?? '已接取')}
    </>
  );
}
