import { List, type RowComponentProps } from 'react-window'
import type { ProjectMember } from '../lib/collaboration'
import type { Task, TaskStatus } from '../lib/tasks'

type VirtualTaskBoardProps = {
  groupedTasks: Record<TaskStatus, Task[]>
  statusOrder: TaskStatus[]
  statusLabels: Record<TaskStatus, string>
  membersByProjectId: Record<string, ProjectMember[]>
  mutating: boolean
  formatDeadline: (deadline: string | null) => string
  formatRecurrence: (task: Task) => string
  formatAssignee: (task: Task, members: ProjectMember[]) => string
  onEdit: (task: Task) => void
  onDelete: (taskId: string) => void
  onDiscuss: (taskId: string) => void
  onPlan: (taskId: string) => void
  onOpenGoogleCalendar: (task: Task) => void
  onDownloadIcs: (task: Task) => void
}

type TaskRowProps = {
  tasks: Task[]
  statusLabels: Record<TaskStatus, string>
  membersByProjectId: Record<string, ProjectMember[]>
  mutating: boolean
  formatDeadline: (deadline: string | null) => string
  formatRecurrence: (task: Task) => string
  formatAssignee: (task: Task, members: ProjectMember[]) => string
  onEdit: (task: Task) => void
  onDelete: (taskId: string) => void
  onDiscuss: (taskId: string) => void
  onPlan: (taskId: string) => void
  onOpenGoogleCalendar: (task: Task) => void
  onDownloadIcs: (task: Task) => void
}

function TaskRow({
  index,
  style,
  tasks,
  statusLabels,
  membersByProjectId,
  mutating,
  formatDeadline,
  formatRecurrence,
  formatAssignee,
  onEdit,
  onDelete,
  onDiscuss,
  onPlan,
  onOpenGoogleCalendar,
  onDownloadIcs,
}: RowComponentProps<TaskRowProps>) {
  const task = tasks[index]

  return (
    <div style={style} className="task-virtual-row">
      <article
        className="task-item"
        title={`Priority: ${task.priority}, Deadline: ${formatDeadline(task.deadline)}`}
      >
        <div className="task-item-main">
          <div className="task-item-row">
            <strong>{task.title}</strong>
            <span className={`task-priority ${task.priority}`}>{task.priority}</span>
          </div>
          <p className={`task-status-tag status-${task.status}`}>{statusLabels[task.status]}</p>
          {task.description ? <p className="task-description">{task.description}</p> : null}
          <p className="task-assignee">
            Assigned to: {formatAssignee(task, membersByProjectId[task.project_id] ?? [])}
          </p>
          <p className="task-deadline">Deadline: {formatDeadline(task.deadline)}</p>
          {task.recurrence_kind !== 'none' ? (
            <p className="task-recurrence">{formatRecurrence(task)}</p>
          ) : null}
        </div>
        <div className="task-item-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => onEdit(task)}
            disabled={mutating}
          >
            Edit
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => onDelete(task.id)}
            disabled={mutating}
          >
            Delete
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => onDiscuss(task.id)}
            disabled={mutating}
          >
            Discuss
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => onPlan(task.id)}
            disabled={mutating}
          >
            Plan
          </button>
          <button
            type="button"
            className="secondary-button task-calendar-btn"
            onClick={() => onOpenGoogleCalendar(task)}
            disabled={mutating || !task.deadline}
          >
            Google
          </button>
          <button
            type="button"
            className="secondary-button task-calendar-btn"
            onClick={() => onDownloadIcs(task)}
            disabled={mutating}
          >
            ICS
          </button>
        </div>
      </article>
    </div>
  )
}

export function VirtualTaskBoard({
  groupedTasks,
  statusOrder,
  statusLabels,
  membersByProjectId,
  mutating,
  formatDeadline,
  formatRecurrence,
  formatAssignee,
  onEdit,
  onDelete,
  onDiscuss,
  onPlan,
  onOpenGoogleCalendar,
  onDownloadIcs,
}: VirtualTaskBoardProps) {
  return (
    <div className="task-status-grid">
      {statusOrder.map((status) => (
        <article key={status} className={`task-group status-${status}`} aria-labelledby={`virtual-group-${status}`}>
          <h3 id={`virtual-group-${status}`}>{statusLabels[status]}</h3>
          {groupedTasks[status].length === 0 ? (
            <p className="task-empty">No tasks</p>
          ) : (
            <List
              className="task-virtual-list"
              rowComponent={TaskRow}
              rowCount={groupedTasks[status].length}
              rowHeight={218}
              rowProps={{
                tasks: groupedTasks[status],
                statusLabels,
                membersByProjectId,
                mutating,
                formatDeadline,
                formatRecurrence,
                formatAssignee,
                onEdit,
                onDelete,
                onDiscuss,
                onPlan,
                onOpenGoogleCalendar,
                onDownloadIcs,
              }}
              defaultHeight={Math.min(560, Math.max(240, groupedTasks[status].length * 218))}
              style={{ height: Math.min(560, Math.max(240, groupedTasks[status].length * 218)) }}
              overscanCount={6}
            />
          )}
        </article>
      ))}
    </div>
  )
}
