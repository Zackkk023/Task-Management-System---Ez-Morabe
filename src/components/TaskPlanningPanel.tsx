import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  addTaskDependency,
  createSubtask,
  fetchDependencyCandidates,
  fetchSubtasks,
  fetchTaskDependencies,
  removeTaskDependency,
  saveTaskRecurrence,
  type TaskDependency,
  type TaskDependencyTarget,
} from '../lib/taskPlanning'
import { deleteTask, updateTask, type RecurrenceKind, type Task, type TaskPriority } from '../lib/tasks'
import './TaskPlanningPanel.css'

type TaskPlanningPanelProps = {
  task: Task
  onClose: () => void
  onTaskUpdated?: (task: Task) => void
}

const PRIORITY_OPTIONS: TaskPriority[] = ['low', 'medium', 'high']
const RECURRENCE_OPTIONS: Array<{ value: RecurrenceKind; label: string }> = [
  { value: 'none', label: 'No recurrence' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

const STATUS_LABELS: Record<Task['status'], string> = {
  pending: 'Pending',
  'in-progress': 'In Progress',
  completed: 'Completed',
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

function formatDate(value: string | null) {
  if (!value) {
    return 'No deadline'
  }

  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function toDatetimeLocalValue(value: string | null) {
  if (!value) {
    return ''
  }

  const date = new Date(value)
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function parseLocalDatetime(value: string) {
  if (!value) {
    return null
  }

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Please provide a valid date.')
  }

  return parsed.toISOString()
}

export function TaskPlanningPanel({ task, onClose, onTaskUpdated }: TaskPlanningPanelProps) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [subtasks, setSubtasks] = useState<Task[]>([])
  const [dependencies, setDependencies] = useState<TaskDependency[]>([])
  const [dependencyCandidates, setDependencyCandidates] = useState<TaskDependencyTarget[]>([])

  const [subtaskTitle, setSubtaskTitle] = useState('')
  const [subtaskDescription, setSubtaskDescription] = useState('')
  const [subtaskPriority, setSubtaskPriority] = useState<TaskPriority>('medium')
  const [subtaskDeadline, setSubtaskDeadline] = useState('')

  const [selectedDependencyTaskId, setSelectedDependencyTaskId] = useState('')

  const [recurrenceKind, setRecurrenceKind] = useState<RecurrenceKind>(task.recurrence_kind)
  const [recurrenceInterval, setRecurrenceInterval] = useState(String(task.recurrence_interval))
  const [recurrenceEndAt, setRecurrenceEndAt] = useState(toDatetimeLocalValue(task.recurrence_end_at))

  const loadData = async () => {
    setLoading(true)
    setErrorMessage('')

    try {
      const [nextSubtasks, nextDependencies, nextCandidates] = await Promise.all([
        fetchSubtasks(task.id),
        fetchTaskDependencies(task.id),
        fetchDependencyCandidates(task),
      ])

      setSubtasks(nextSubtasks)
      setDependencies(nextDependencies)
      setDependencyCandidates(nextCandidates)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setRecurrenceKind(task.recurrence_kind)
    setRecurrenceInterval(String(task.recurrence_interval))
    setRecurrenceEndAt(toDatetimeLocalValue(task.recurrence_end_at))
    setSuccessMessage('')
    setErrorMessage('')
  }, [task])

  useEffect(() => {
    void loadData()
  }, [task.id])

  const availableDependencyOptions = useMemo(() => {
    const selectedIds = new Set(dependencies.map((item) => item.depends_on_task_id))
    return dependencyCandidates.filter((candidate) => !selectedIds.has(candidate.id))
  }, [dependencies, dependencyCandidates])

  useEffect(() => {
    if (availableDependencyOptions.length === 0) {
      setSelectedDependencyTaskId('')
      return
    }

    setSelectedDependencyTaskId((previous) => {
      if (previous && availableDependencyOptions.some((item) => item.id === previous)) {
        return previous
      }
      return availableDependencyOptions[0].id
    })
  }, [availableDependencyOptions])

  const handleCreateSubtask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!subtaskTitle.trim()) {
      setErrorMessage('Subtask title is required.')
      return
    }

    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')

    try {
      const created = await createSubtask(task, {
        title: subtaskTitle.trim(),
        description: subtaskDescription.trim() || null,
        priority: subtaskPriority,
        deadline: parseLocalDatetime(subtaskDeadline),
      })
      setSubtasks((previous) => [...previous, created])
      setSubtaskTitle('')
      setSubtaskDescription('')
      setSubtaskPriority('medium')
      setSubtaskDeadline('')
      setSuccessMessage('Subtask added.')
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleSubtaskStatus = async (subtask: Task) => {
    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')

    const nextStatus = subtask.status === 'completed' ? 'pending' : 'completed'
    try {
      const updated = await updateTask(subtask.id, {
        status: nextStatus,
      })
      setSubtasks((previous) =>
        previous.map((item) => (item.id === subtask.id ? updated : item)),
      )
      setSuccessMessage(`Subtask moved to ${STATUS_LABELS[nextStatus]}.`)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteSubtask = async (subtask: Task) => {
    const confirmed = window.confirm('Delete this subtask?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')

    try {
      await deleteTask(subtask.id)
      setSubtasks((previous) => previous.filter((item) => item.id !== subtask.id))
      setSuccessMessage('Subtask deleted.')
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleAddDependency = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedDependencyTaskId) {
      setErrorMessage('Select a dependency task first.')
      return
    }

    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')
    try {
      const created = await addTaskDependency(task.id, selectedDependencyTaskId)
      setDependencies((previous) => [...previous, created])
      setSuccessMessage('Dependency linked.')
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveDependency = async (dependency: TaskDependency) => {
    const confirmed = window.confirm('Remove this dependency?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')
    try {
      await removeTaskDependency(dependency.id)
      setDependencies((previous) => previous.filter((item) => item.id !== dependency.id))
      setSuccessMessage('Dependency removed.')
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveRecurrence = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setSaving(true)
    setErrorMessage('')
    setSuccessMessage('')

    try {
      const interval = Number(recurrenceInterval)
      const updated = await saveTaskRecurrence(task.id, {
        recurrence_kind: recurrenceKind,
        recurrence_interval: Number.isFinite(interval) ? interval : 1,
        recurrence_end_at: parseLocalDatetime(recurrenceEndAt),
      })
      onTaskUpdated?.(updated)
      setSuccessMessage('Recurrence settings saved.')
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="planning-card" aria-label={`Task planning for ${task.title}`}>
      <header className="planning-header">
        <div>
          <h3>Task Planning</h3>
          <p>{task.title}</p>
        </div>
        <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
          Close
        </button>
      </header>

      {loading ? <p className="status-message compact">Loading planning details...</p> : null}

      <div className="planning-grid">
        <article className="planning-section">
          <h4>Subtasks</h4>
          <form className="planning-form" onSubmit={handleCreateSubtask}>
            <label>
              Subtask title
              <input
                type="text"
                value={subtaskTitle}
                onChange={(event) => setSubtaskTitle(event.target.value)}
                maxLength={120}
                placeholder="e.g. Draft acceptance criteria"
                required
              />
            </label>

            <label>
              Description
              <textarea
                value={subtaskDescription}
                onChange={(event) => setSubtaskDescription(event.target.value)}
                rows={2}
                placeholder="Optional details"
              />
            </label>

            <div className="planning-row">
              <label>
                Priority
                <select
                  value={subtaskPriority}
                  onChange={(event) => setSubtaskPriority(event.target.value as TaskPriority)}
                >
                  {PRIORITY_OPTIONS.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority[0].toUpperCase() + priority.slice(1)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Deadline
                <input
                  type="datetime-local"
                  value={subtaskDeadline}
                  onChange={(event) => setSubtaskDeadline(event.target.value)}
                />
              </label>
            </div>

            <button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Add subtask'}
            </button>
          </form>

          <ul className="planning-list">
            {subtasks.map((subtask) => (
              <li key={subtask.id} className="planning-item">
                <div className="planning-item-main">
                  <strong>{subtask.title}</strong>
                  <p>{STATUS_LABELS[subtask.status]} - {formatDate(subtask.deadline)}</p>
                </div>
                <div className="planning-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleToggleSubtaskStatus(subtask)}
                    disabled={saving}
                  >
                    {subtask.status === 'completed' ? 'Mark pending' : 'Mark done'}
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => void handleDeleteSubtask(subtask)}
                    disabled={saving}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
            {!loading && subtasks.length === 0 ? <li className="task-empty">No subtasks yet.</li> : null}
          </ul>
        </article>

        <article className="planning-section">
          <h4>Dependencies</h4>
          <form className="planning-form" onSubmit={handleAddDependency}>
            <label>
              Blocked by task
              <select
                value={selectedDependencyTaskId}
                onChange={(event) => setSelectedDependencyTaskId(event.target.value)}
                disabled={saving || availableDependencyOptions.length === 0}
              >
                {availableDependencyOptions.length === 0 ? (
                  <option value="">No eligible tasks</option>
                ) : null}
                {availableDependencyOptions.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={saving || availableDependencyOptions.length === 0}>
              {saving ? 'Saving...' : 'Add dependency'}
            </button>
          </form>

          <ul className="planning-list">
            {dependencies.map((dependency) => (
              <li key={dependency.id} className="planning-item">
                <div className="planning-item-main">
                  <strong>{dependency.depends_on_task?.title ?? 'Unknown task'}</strong>
                  <p>
                    {dependency.depends_on_task
                      ? `${STATUS_LABELS[dependency.depends_on_task.status]} - ${formatDate(dependency.depends_on_task.deadline)}`
                      : 'Unavailable'}
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void handleRemoveDependency(dependency)}
                  disabled={saving}
                >
                  Remove
                </button>
              </li>
            ))}
            {!loading && dependencies.length === 0 ? (
              <li className="task-empty">No dependencies linked.</li>
            ) : null}
          </ul>

          <h4>Recurrence</h4>
          <form className="planning-form" onSubmit={handleSaveRecurrence}>
            <label>
              Repeat
              <select
                value={recurrenceKind}
                onChange={(event) => setRecurrenceKind(event.target.value as RecurrenceKind)}
              >
                {RECURRENCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="planning-row">
              <label>
                Every
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={recurrenceInterval}
                  onChange={(event) => setRecurrenceInterval(event.target.value)}
                  disabled={recurrenceKind === 'none'}
                />
              </label>

              <label>
                End date
                <input
                  type="datetime-local"
                  value={recurrenceEndAt}
                  onChange={(event) => setRecurrenceEndAt(event.target.value)}
                  disabled={recurrenceKind === 'none'}
                />
              </label>
            </div>

            <button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save recurrence'}
            </button>
          </form>
        </article>
      </div>

      {errorMessage ? <p className="error-message" role="alert">{errorMessage}</p> : null}
      {successMessage ? <p className="success-message" role="status">{successMessage}</p> : null}
    </section>
  )
}
