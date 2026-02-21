import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import { fetchProjectMembers, type ProjectMember } from '../lib/collaboration'
import { createTask, type RecurrenceKind, type TaskPriority } from '../lib/tasks'
import { fetchProjectsForCurrentUser, type Project } from '../lib/projects'
import './AddTaskForm.css'

type AddTaskFormProps = {
  onTaskCreated?: () => void
  projectRefreshKey?: number
  defaultProjectId?: string
}

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high']
const RECURRENCE_OPTIONS: Array<{ value: RecurrenceKind; label: string }> = [
  { value: 'none', label: 'No recurrence' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

type FieldErrors = {
  title?: string
  projectId?: string
  deadline?: string
  recurrenceInterval?: string
  recurrenceEndAt?: string
}

function validateForm(
  title: string,
  projectId: string,
  deadline: string,
  recurrenceKind: RecurrenceKind,
  recurrenceInterval: string,
  recurrenceEndAt: string,
) {
  const errors: FieldErrors = {}

  if (!title.trim()) {
    errors.title = 'Title is required.'
  }

  if (!projectId) {
    errors.projectId = 'Please select a project.'
  }

  if (deadline) {
    const parsed = new Date(deadline)
    if (Number.isNaN(parsed.getTime())) {
      errors.deadline = 'Please enter a valid deadline.'
    }
  }

  if (recurrenceKind !== 'none') {
    const interval = Number(recurrenceInterval)
    if (!Number.isInteger(interval) || interval < 1) {
      errors.recurrenceInterval = 'Recurrence interval must be a whole number greater than 0.'
    }

    if (recurrenceEndAt) {
      const parsedEndAt = new Date(recurrenceEndAt)
      if (Number.isNaN(parsedEndAt.getTime())) {
        errors.recurrenceEndAt = 'Please provide a valid recurrence end date.'
      }
    }
  }

  return errors
}

export function AddTaskForm({
  onTaskCreated,
  projectRefreshKey = 0,
  defaultProjectId,
}: AddTaskFormProps) {
  const toast = useToast()
  const [projects, setProjects] = useState<Project[]>([])
  const [loadingProjects, setLoadingProjects] = useState(true)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [deadline, setDeadline] = useState('')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [recurrenceKind, setRecurrenceKind] = useState<RecurrenceKind>('none')
  const [recurrenceInterval, setRecurrenceInterval] = useState('1')
  const [recurrenceEndAt, setRecurrenceEndAt] = useState('')
  const [projectMembers, setProjectMembers] = useState<ProjectMember[]>([])
  const [assigneeUserId, setAssigneeUserId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const noProjects = useMemo(() => !loadingProjects && projects.length === 0, [loadingProjects, projects.length])

  useEffect(() => {
    const loadProjects = async () => {
      setLoadingProjects(true)
      try {
        const fetched = await fetchProjectsForCurrentUser()
        setProjects(fetched)
        setProjectId((previous) => previous || fetched[0]?.id || '')
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load projects.'
        toast.error(message, {
          retry: {
            label: 'Retry',
            onClick: () => void loadProjects(),
          },
        })
      } finally {
        setLoadingProjects(false)
      }
    }

    void loadProjects()
  }, [projectRefreshKey])

  useEffect(() => {
    if (!defaultProjectId || defaultProjectId === 'all') {
      return
    }

    const exists = projects.some((project) => project.id === defaultProjectId)
    if (exists) {
      setProjectId(defaultProjectId)
    }
  }, [defaultProjectId, projects])

  useEffect(() => {
    const loadMembers = async () => {
      if (!projectId) {
        setProjectMembers([])
        setAssigneeUserId('')
        return
      }

      try {
        const members = await fetchProjectMembers(projectId)
        setProjectMembers(members)
        setAssigneeUserId((previous) => {
          if (previous && members.some((member) => member.user_id === previous)) {
            return previous
          }
          return ''
        })
      } catch {
        setProjectMembers([])
        setAssigneeUserId('')
      }
    }

    void loadMembers()
  }, [projectId])

  const submitTask = async () => {
    setFieldErrors({})

    const validationErrors = validateForm(
      title,
      projectId,
      deadline,
      recurrenceKind,
      recurrenceInterval,
      recurrenceEndAt,
    )
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      toast.error('Please fix the highlighted fields.')
      return false
    }

    setSubmitting(true)
    try {
      const parsedRecurrenceInterval = Number(recurrenceInterval)
      await createTask({
        project_id: projectId,
        assignee_user_id: assigneeUserId || null,
        title: title.trim(),
        description: description.trim() || null,
        priority,
        deadline: deadline ? new Date(deadline).toISOString() : null,
        recurrence_kind: recurrenceKind,
        recurrence_interval:
          recurrenceKind === 'none' ? 1 : Number.isFinite(parsedRecurrenceInterval) ? parsedRecurrenceInterval : 1,
        recurrence_end_at:
          recurrenceKind === 'none'
            ? null
            : recurrenceEndAt
              ? new Date(recurrenceEndAt).toISOString()
              : null,
      })

      toast.success('Task created successfully.')
      setTitle('')
      setDescription('')
      setDeadline('')
      setPriority('medium')
      setRecurrenceKind('none')
      setRecurrenceInterval('1')
      setRecurrenceEndAt('')
      setAssigneeUserId('')
      onTaskCreated?.()
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create task.'
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void submitTask(),
        },
      })
      return false
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await submitTask()
  }

  return (
    <section className="add-task-card" aria-label="Create a new task">
      <h2>Add Task</h2>
      <form onSubmit={handleSubmit} className="add-task-form">
        <label>
          Title <span className="required">*</span>
          <input
            type="text"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setFieldErrors((previous) => ({ ...previous, title: undefined }))
            }}
            placeholder="e.g. Build dashboard page"
            title="Write a specific action-oriented title"
            maxLength={120}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={fieldErrors.title ? 'task-title-error' : 'task-title-hint'}
            required
          />
          {fieldErrors.title ? (
            <span id="task-title-error" className="field-error">
              {fieldErrors.title}
            </span>
          ) : (
            <span id="task-title-hint" className="field-hint">
              Keep titles short and clear.
            </span>
          )}
        </label>

        <label>
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional details"
            title="Add supporting details or acceptance criteria"
            rows={3}
          />
        </label>

        <div className="add-task-grid">
          <label>
            Deadline
            <input
              type="datetime-local"
              value={deadline}
              onChange={(event) => {
                setDeadline(event.target.value)
                setFieldErrors((previous) => ({ ...previous, deadline: undefined }))
              }}
              title="Optional due date and time"
              aria-invalid={Boolean(fieldErrors.deadline)}
              aria-describedby={fieldErrors.deadline ? 'task-deadline-error' : 'task-deadline-hint'}
            />
            {fieldErrors.deadline ? (
              <span id="task-deadline-error" className="field-error">
                {fieldErrors.deadline}
              </span>
            ) : (
              <span id="task-deadline-hint" className="field-hint">
                Leave blank if there is no due date.
              </span>
            )}
          </label>

          <label>
            Priority
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value as TaskPriority)}
              title="Set urgency for this task"
            >
              {PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {item[0].toUpperCase() + item.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="add-task-grid">
          <label>
            Repeat
            <select
              value={recurrenceKind}
              onChange={(event) => {
                setRecurrenceKind(event.target.value as RecurrenceKind)
                setFieldErrors((previous) => ({
                  ...previous,
                  recurrenceInterval: undefined,
                  recurrenceEndAt: undefined,
                }))
              }}
              title="Choose how often this task repeats"
            >
              {RECURRENCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Every
            <input
              type="number"
              min={1}
              step={1}
              value={recurrenceInterval}
              onChange={(event) => {
                setRecurrenceInterval(event.target.value)
                setFieldErrors((previous) => ({ ...previous, recurrenceInterval: undefined }))
              }}
              disabled={recurrenceKind === 'none'}
              aria-invalid={Boolean(fieldErrors.recurrenceInterval)}
              aria-describedby={fieldErrors.recurrenceInterval ? 'task-recurrence-interval-error' : undefined}
            />
            {fieldErrors.recurrenceInterval ? (
              <span id="task-recurrence-interval-error" className="field-error">
                {fieldErrors.recurrenceInterval}
              </span>
            ) : null}
          </label>
        </div>

        <label>
          Recurrence end
          <input
            type="datetime-local"
            value={recurrenceEndAt}
            onChange={(event) => {
              setRecurrenceEndAt(event.target.value)
              setFieldErrors((previous) => ({ ...previous, recurrenceEndAt: undefined }))
            }}
            disabled={recurrenceKind === 'none'}
            aria-invalid={Boolean(fieldErrors.recurrenceEndAt)}
            aria-describedby={fieldErrors.recurrenceEndAt ? 'task-recurrence-end-error' : 'task-recurrence-end-hint'}
          />
          {fieldErrors.recurrenceEndAt ? (
            <span id="task-recurrence-end-error" className="field-error">
              {fieldErrors.recurrenceEndAt}
            </span>
          ) : (
            <span id="task-recurrence-end-hint" className="field-hint">
              Optional cutoff for recurring task generation.
            </span>
          )}
        </label>

        <label>
          Project <span className="required">*</span>
          <select
            value={projectId}
            onChange={(event) => {
              setProjectId(event.target.value)
              setFieldErrors((previous) => ({ ...previous, projectId: undefined }))
            }}
            disabled={loadingProjects || noProjects}
            title="Choose a project for this task"
            aria-invalid={Boolean(fieldErrors.projectId)}
            aria-describedby={fieldErrors.projectId ? 'task-project-error' : undefined}
            required
          >
            {!projectId ? <option value="">Select a project</option> : null}
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          {fieldErrors.projectId ? (
            <span id="task-project-error" className="field-error">
              {fieldErrors.projectId}
            </span>
          ) : null}
        </label>

        <label>
          Assign to teammate
          <select
            value={assigneeUserId}
            onChange={(event) => setAssigneeUserId(event.target.value)}
            disabled={!projectId || projectMembers.length === 0}
            title="Optional assignee for this task"
          >
            <option value="">Unassigned (defaults to creator)</option>
            {projectMembers.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.email ?? 'Unknown member'}
              </option>
            ))}
          </select>
        </label>

        {loadingProjects ? <p className="status-message compact" role="status">Loading projects...</p> : null}
        {noProjects ? (
          <p className="error-message" role="alert">
            No projects found. Create a project first to add tasks.
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || loadingProjects || noProjects}
          aria-busy={submitting}
          title="Create a new task"
        >
          {submitting ? 'Creating task...' : 'Create task'}
        </button>
      </form>
    </section>
  )
}
