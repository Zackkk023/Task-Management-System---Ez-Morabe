import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { buildGoogleCalendarUrl, downloadTaskIcsFile } from '../lib/calendar'
import { fetchProjectMembers, type ProjectMember } from '../lib/collaboration'
import { fetchProjectsForCurrentUser, type Project } from '../lib/projects'
import { supabase } from '../lib/supabaseClient'
import {
  deleteTask,
  fetchTasksForCurrentUser,
  updateTask,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskInput,
} from '../lib/tasks'
import { useToast } from '../context/ToastContext'
import { ConfirmModal } from './ConfirmModal'
import { TaskDiscussionPanel } from './TaskDiscussionPanel'
import { TaskPlanningPanel } from './TaskPlanningPanel'
import { VirtualTaskBoard } from './VirtualTaskBoard'
import './TaskList.css'

type SortOption = 'manual' | 'due-date' | 'priority'
type TaskListProps = {
  refreshKey?: number
  selectedProjectId?: string
  projectRefreshKey?: number
}
type EditFormState = {
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  deadline: string
  project_id: string
  assignee_user_id: string
}
type PendingAction =
  | {
      type: 'update'
      taskId: string
      payload: UpdateTaskInput
    }
  | {
      type: 'delete'
      taskId: string
    }

const STATUS_ORDER: TaskStatus[] = ['pending', 'in-progress', 'completed']
const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pending',
  'in-progress': 'In Progress',
  completed: 'Completed',
}
const PRIORITY_OPTIONS: TaskPriority[] = ['low', 'medium', 'high']
const PRIORITY_WEIGHTS: Record<Task['priority'], number> = {
  high: 3,
  medium: 2,
  low: 1,
}
const INITIAL_VISIBLE = 18
const LOAD_MORE_STEP = 18

function toDatetimeLocalValue(deadline: string | null) {
  if (!deadline) {
    return ''
  }

  const date = new Date(deadline)
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function deadlineWeight(deadline: string | null) {
  if (!deadline) {
    return Number.MAX_SAFE_INTEGER
  }
  return new Date(deadline).getTime()
}

function sortTasks(tasks: Task[], sortBy: SortOption) {
  if (sortBy === 'manual') {
    return [...tasks]
  }

  return [...tasks].sort((a, b) => {
    if (sortBy === 'due-date') {
      const dueDiff = deadlineWeight(a.deadline) - deadlineWeight(b.deadline)
      if (dueDiff !== 0) {
        return dueDiff
      }
      return PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority]
    }

    const priorityDiff = PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority]
    if (priorityDiff !== 0) {
      return priorityDiff
    }
    return deadlineWeight(a.deadline) - deadlineWeight(b.deadline)
  })
}

function formatDeadline(deadline: string | null) {
  if (!deadline) {
    return 'No deadline'
  }
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(deadline))
}

function formatAssignee(task: Task, members: ProjectMember[]) {
  if (!task.assignee_user_id) {
    return 'Unassigned'
  }
  const member = members.find((item) => item.user_id === task.assignee_user_id)
  return member?.email ?? 'Unknown teammate'
}

function formatRecurrence(task: Task) {
  if (task.recurrence_kind === 'none') {
    return 'Does not repeat'
  }

  const interval = Math.max(task.recurrence_interval, 1)
  if (task.recurrence_kind === 'daily') {
    return `Repeats every ${interval} day${interval === 1 ? '' : 's'}`
  }
  if (task.recurrence_kind === 'weekly') {
    return `Repeats every ${interval} week${interval === 1 ? '' : 's'}`
  }
  return `Repeats every ${interval} month${interval === 1 ? '' : 's'}`
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

function validateEditForm(form: EditFormState) {
  if (!form.title.trim()) {
    return 'Task title is required.'
  }

  if (!form.project_id) {
    return 'Please select a project.'
  }

  if (form.deadline && Number.isNaN(new Date(form.deadline).getTime())) {
    return 'Please provide a valid deadline.'
  }

  return ''
}

function groupTasks(tasks: Task[], sortBy: SortOption) {
  const sorted = sortTasks(tasks, sortBy)
  const groups: Record<TaskStatus, Task[]> = {
    pending: [],
    'in-progress': [],
    completed: [],
  }

  for (const task of sorted) {
    groups[task.status].push(task)
  }

  return groups
}

function flattenGroups(groups: Record<TaskStatus, Task[]>) {
  return STATUS_ORDER.flatMap((status) => groups[status])
}

function moveTask(
  groups: Record<TaskStatus, Task[]>,
  sourceStatus: TaskStatus,
  destinationStatus: TaskStatus,
  sourceIndex: number,
  destinationIndex: number,
) {
  if (sourceStatus === destinationStatus) {
    const reordered = [...groups[sourceStatus]]
    const [movedTask] = reordered.splice(sourceIndex, 1)
    if (!movedTask) {
      return null
    }
    reordered.splice(destinationIndex, 0, movedTask)
    return {
      nextGroups: {
        ...groups,
        [sourceStatus]: reordered,
      },
      movedTask,
      statusChanged: false,
    }
  }

  const sourceTasks = [...groups[sourceStatus]]
  const destinationTasks = [...groups[destinationStatus]]
  const [movedTask] = sourceTasks.splice(sourceIndex, 1)
  if (!movedTask) {
    return null
  }

  const updatedTask: Task = {
    ...movedTask,
    status: destinationStatus,
  }
  destinationTasks.splice(destinationIndex, 0, updatedTask)

  return {
    nextGroups: {
      ...groups,
      [sourceStatus]: sourceTasks,
      [destinationStatus]: destinationTasks,
    },
    movedTask: updatedTask,
    statusChanged: true,
  }
}

function initialVisibleState() {
  return {
    pending: INITIAL_VISIBLE,
    'in-progress': INITIAL_VISIBLE,
    completed: INITIAL_VISIBLE,
  }
}

export function TaskList({
  refreshKey = 0,
  selectedProjectId = 'all',
  projectRefreshKey = 0,
}: TaskListProps) {
  const toast = useToast()
  const [tasks, setTasks] = useState<Task[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [mutating, setMutating] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('manual')
  const [searchQuery, setSearchQuery] = useState('')
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const [visibleByStatus, setVisibleByStatus] = useState(initialVisibleState())
  const [editTaskId, setEditTaskId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<EditFormState | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [discussionTaskId, setDiscussionTaskId] = useState<string | null>(null)
  const [planningTaskId, setPlanningTaskId] = useState<string | null>(null)
  const [membersByProjectId, setMembersByProjectId] = useState<Record<string, ProjectMember[]>>({})

  const loadMemberDirectory = async (projectIds: string[]) => {
    if (!projectIds.length) {
      setMembersByProjectId({})
      return
    }

    const settled: Array<[string, ProjectMember[]]> = await Promise.all(
      projectIds.map(async (projectId): Promise<[string, ProjectMember[]]> => {
        try {
          const members = await fetchProjectMembers(projectId)
          return [projectId, members]
        } catch {
          return [projectId, []]
        }
      }),
    )

    const nextMap: Record<string, ProjectMember[]> = {}
    for (const [projectId, members] of settled) {
      nextMap[projectId] = members
    }
    setMembersByProjectId(nextMap)
  }

  const loadData = async () => {
    setErrorMessage('')
    setLoading(true)
    try {
      const [fetchedTasks, fetchedProjects] = await Promise.all([
        fetchTasksForCurrentUser({
          projectId: selectedProjectId !== 'all' ? selectedProjectId : undefined,
          parentTaskId: null,
        }),
        fetchProjectsForCurrentUser(),
      ])
      setTasks(fetchedTasks)
      setProjects(fetchedProjects)
      const taskProjectIds = Array.from(new Set(fetchedTasks.map((task) => task.project_id)))
      const projectIds =
        selectedProjectId !== 'all'
          ? [selectedProjectId]
          : taskProjectIds.length
            ? taskProjectIds
            : fetchedProjects.map((project) => project.id)
      await loadMemberDirectory(projectIds)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [refreshKey, selectedProjectId, projectRefreshKey])

  const loadTasksOnly = async () => {
    const fetchedTasks = await fetchTasksForCurrentUser({
      projectId: selectedProjectId !== 'all' ? selectedProjectId : undefined,
      parentTaskId: null,
    })
    setTasks(fetchedTasks)
    const taskProjectIds = Array.from(new Set(fetchedTasks.map((task) => task.project_id)))
    if (taskProjectIds.length) {
      await loadMemberDirectory(taskProjectIds)
    }
  }

  useEffect(() => {
    const channel = supabase
      .channel('tasks-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, async (payload) => {
        const eventType = payload.eventType
        const rowNew = payload.new as Record<string, unknown> | null
        const rowOld = payload.old as Record<string, unknown> | null
        const projectFilter = selectedProjectId

        const matchesProject = (row: Record<string, unknown> | null) => {
          if (!row) {
            return false
          }
          if (projectFilter === 'all') {
            return true
          }
          return row.project_id === projectFilter
        }

        const shouldRefresh =
          (eventType === 'INSERT' && matchesProject(rowNew)) ||
          (eventType === 'UPDATE' && (matchesProject(rowNew) || matchesProject(rowOld))) ||
          (eventType === 'DELETE' && matchesProject(rowOld))

        if (!shouldRefresh) {
          return
        }

        try {
          await loadTasksOnly()
          setAnnouncement('Task board synced with new updates.')
        } catch {
          setErrorMessage('Realtime sync failed. Refresh the board.')
        }
      })
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [selectedProjectId])

  const visibleTasks = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase()
    if (!query) {
      return tasks
    }

    return tasks.filter((task) => {
      const title = task.title.toLowerCase()
      const description = (task.description ?? '').toLowerCase()
      return title.includes(query) || description.includes(query)
    })
  }, [deferredSearchQuery, tasks])

  const groupedTasks = useMemo(() => groupTasks(visibleTasks, sortBy), [sortBy, visibleTasks])
  const discussionTask = useMemo(
    () => tasks.find((task) => task.id === discussionTaskId) ?? null,
    [discussionTaskId, tasks],
  )
  const planningTask = useMemo(
    () => tasks.find((task) => task.id === planningTaskId) ?? null,
    [planningTaskId, tasks],
  )

  const displayedGroups = useMemo(
    () =>
      ({
        pending: groupedTasks.pending.slice(0, visibleByStatus.pending),
        'in-progress': groupedTasks['in-progress'].slice(0, visibleByStatus['in-progress']),
        completed: groupedTasks.completed.slice(0, visibleByStatus.completed),
      }) as Record<TaskStatus, Task[]>,
    [groupedTasks, visibleByStatus],
  )

  const hasMoreByStatus = useMemo(
    () =>
      ({
        pending: groupedTasks.pending.length > displayedGroups.pending.length,
        'in-progress': groupedTasks['in-progress'].length > displayedGroups['in-progress'].length,
        completed: groupedTasks.completed.length > displayedGroups.completed.length,
      }) as Record<TaskStatus, boolean>,
    [displayedGroups, groupedTasks],
  )

  const hasHiddenTasks = useMemo(
    () => STATUS_ORDER.some((status) => hasMoreByStatus[status]),
    [hasMoreByStatus],
  )

  useEffect(() => {
    setVisibleByStatus(initialVisibleState())
  }, [selectedProjectId, deferredSearchQuery, sortBy])

  const isManualSort = sortBy === 'manual'
  const isDragEnabled = isManualSort && !deferredSearchQuery.trim() && !hasHiddenTasks
  const virtualizedMode = !isManualSort && !editTaskId && visibleTasks.length > 120

  const confirmModalMeta = useMemo(() => {
    if (!pendingAction) {
      return null
    }

    if (pendingAction.type === 'delete') {
      return {
        title: 'Delete task?',
        message: 'This action cannot be undone.',
        confirmText: 'Delete',
        confirmVariant: 'danger' as const,
      }
    }

    return {
      title: 'Save changes?',
      message: 'Task details and status will be updated.',
      confirmText: 'Save changes',
      confirmVariant: 'primary' as const,
    }
  }, [pendingAction])

  const handleStartEdit = (task: Task) => {
    setErrorMessage('')
    setEditTaskId(task.id)
    setEditForm({
      title: task.title,
      description: task.description ?? '',
      status: task.status,
      priority: task.priority,
      deadline: toDatetimeLocalValue(task.deadline),
      project_id: task.project_id,
      assignee_user_id: task.assignee_user_id ?? '',
    })
  }

  const handleCancelEdit = () => {
    setEditTaskId(null)
    setEditForm(null)
  }

  const handleRequestUpdate = (taskId: string) => {
    if (taskId !== editTaskId || !editForm) {
      return
    }

    setErrorMessage('')
    const validationMessage = validateEditForm(editForm)
    if (validationMessage) {
      setErrorMessage(validationMessage)
      return
    }

    const payload: UpdateTaskInput = {
      title: editForm.title.trim(),
      description: editForm.description.trim() || null,
      status: editForm.status,
      priority: editForm.priority,
      project_id: editForm.project_id,
      assignee_user_id: editForm.assignee_user_id || null,
      deadline: editForm.deadline ? new Date(editForm.deadline).toISOString() : null,
    }

    setPendingAction({
      type: 'update',
      taskId,
      payload,
    })
  }

  const handleRequestDelete = (taskId: string) => {
    setErrorMessage('')
    setPendingAction({
      type: 'delete',
      taskId,
    })
  }

  const handleConfirmAction = async () => {
    if (!pendingAction) {
      return
    }

    setMutating(true)
    const action = pendingAction
    try {
      if (action.type === 'update') {
        const updated = await updateTask(action.taskId, action.payload)
        setTasks((previous) =>
          previous.map((task) => (task.id === action.taskId ? updated : task)),
        )
        toast.success('Task updated successfully.')
        setAnnouncement(`Task ${updated.title} updated.`)
        handleCancelEdit()
      } else {
        const deletedTask = tasks.find((task) => task.id === action.taskId)
        await deleteTask(action.taskId)
        setTasks((previous) => previous.filter((task) => task.id !== action.taskId))
        if (editTaskId === action.taskId) {
          handleCancelEdit()
        }
        if (discussionTaskId === action.taskId) {
          setDiscussionTaskId(null)
        }
        if (planningTaskId === action.taskId) {
          setPlanningTaskId(null)
        }
        toast.success('Task deleted successfully.')
        setAnnouncement(`Task ${deletedTask?.title ?? ''} deleted.`)
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setMutating(false)
      setPendingAction(null)
    }
  }

  const handleCancelConfirm = () => {
    if (mutating) {
      return
    }
    setPendingAction(null)
  }

  const handleLoadMore = (status: TaskStatus) => {
    setVisibleByStatus((previous) => ({
      ...previous,
      [status]: previous[status] + LOAD_MORE_STEP,
    }))
  }

  const handleOpenGoogleCalendar = (task: Task) => {
    setErrorMessage('')

    if (!task.deadline) {
      toast.error('Add a deadline before syncing this task to Google Calendar.')
      return
    }

    try {
      const url = buildGoogleCalendarUrl(task)
      window.open(url, '_blank', 'noopener,noreferrer')
      toast.success('Google Calendar draft opened.')
      setAnnouncement(`Google Calendar draft opened for task ${task.title}.`)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const handleDownloadIcs = (task: Task) => {
    setErrorMessage('')

    try {
      downloadTaskIcsFile(task)
      toast.success('Calendar file downloaded.')
      setAnnouncement(`Calendar file downloaded for task ${task.title}.`)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const handleDragEnd = async (result: DropResult) => {
    if (!isDragEnabled || mutating) {
      return
    }

    const { source, destination } = result
    if (!destination) {
      return
    }

    if (
      source.droppableId === destination.droppableId &&
      source.index === destination.index
    ) {
      return
    }

    const sourceStatus = source.droppableId as TaskStatus
    const destinationStatus = destination.droppableId as TaskStatus

    if (!STATUS_ORDER.includes(sourceStatus) || !STATUS_ORDER.includes(destinationStatus)) {
      return
    }

    const previousTasks = tasks
    const manualGroups = groupTasks(previousTasks, 'manual')
    const moveResult = moveTask(
      manualGroups,
      sourceStatus,
      destinationStatus,
      source.index,
      destination.index,
    )

    if (!moveResult) {
      return
    }

    const nextTasks = flattenGroups(moveResult.nextGroups)
    setTasks(nextTasks)
    setErrorMessage('')

    if (moveResult.statusChanged) {
      try {
        setMutating(true)
        await updateTask(moveResult.movedTask.id, {
          status: destinationStatus,
        })
        toast.success('Task moved successfully.')
        setAnnouncement(
          `Task ${moveResult.movedTask.title} moved to ${STATUS_LABELS[destinationStatus]}.`,
        )
      } catch (error) {
        setTasks(previousTasks)
        toast.error(getErrorMessage(error))
      } finally {
        setMutating(false)
      }
    }
  }

  return (
    <section className="task-list" aria-labelledby="task-board-heading">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <header className="task-list-header">
        <div>
          <h2 id="task-board-heading">Task Board</h2>
          <p className="task-hint">
            Drag tasks between lanes in manual mode. Use keyboard Tab and Enter for all actions.
          </p>
        </div>
        <div className="task-list-controls" role="group" aria-label="Task board controls">
          <label className="task-list-sort">
            Sort by
            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortOption)}
              title="Change task sorting mode"
              aria-label="Sort tasks"
            >
              <option value="manual">Manual (drag and drop)</option>
              <option value="due-date">Due date</option>
              <option value="priority">Priority</option>
            </select>
          </label>
          <label className="task-list-search">
            Search
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Title or description"
              title="Search tasks by title or description"
              aria-label="Search tasks"
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void loadData()}
            aria-label="Refresh task board"
            title="Refresh tasks"
          >
            Refresh
          </button>
        </div>
      </header>

      {loading ? (
        <p className="status-message compact" role="status">
          Loading tasks...
        </p>
      ) : null}
      {!loading && errorMessage ? <p className="error-message" role="alert">{errorMessage}</p> : null}
      {!loading && !errorMessage && !isDragEnabled ? (
        <p className="task-hint">
          {virtualizedMode
            ? 'Virtualized mode is active for large task sets. Switch to Manual sort to use drag and drop.'
            : !isManualSort
              ? 'Switch to Manual sort to enable drag and drop.'
              : hasHiddenTasks
                ? 'Load all tasks in each lane to enable drag and drop.'
                : 'Clear search to enable drag and drop.'}
        </p>
      ) : null}
      {!loading && !errorMessage ? (
        <p className="task-hint">
          Showing {visibleTasks.length} of {tasks.length} task(s)
        </p>
      ) : null}

      {!loading && !errorMessage ? (
        virtualizedMode ? (
          <VirtualTaskBoard
            groupedTasks={groupedTasks}
            statusOrder={STATUS_ORDER}
            statusLabels={STATUS_LABELS}
            membersByProjectId={membersByProjectId}
            mutating={mutating}
            formatDeadline={formatDeadline}
            formatRecurrence={formatRecurrence}
            formatAssignee={formatAssignee}
            onEdit={handleStartEdit}
            onDelete={handleRequestDelete}
            onDiscuss={setDiscussionTaskId}
            onPlan={setPlanningTaskId}
            onOpenGoogleCalendar={handleOpenGoogleCalendar}
            onDownloadIcs={handleDownloadIcs}
          />
        ) : (
        <DragDropContext onDragEnd={(result) => void handleDragEnd(result)}>
          <div className="task-status-grid">
            {STATUS_ORDER.map((status) => (
              <Droppable key={status} droppableId={status} isDropDisabled={!isDragEnabled || mutating}>
                {(dropProvided, dropSnapshot) => (
                  <article
                    className={`task-group status-${status} ${dropSnapshot.isDraggingOver ? 'drag-over' : ''}`}
                    ref={dropProvided.innerRef}
                    {...dropProvided.droppableProps}
                    aria-labelledby={`group-${status}`}
                  >
                    <h3 id={`group-${status}`}>{STATUS_LABELS[status]}</h3>
                    {groupedTasks[status].length === 0 ? (
                      <p className="task-empty">No tasks</p>
                    ) : null}
                    <ul className="task-items" role="list" aria-label={`${STATUS_LABELS[status]} tasks`}>
                      {displayedGroups[status].map((task, index) => (
                        <Draggable
                          key={task.id}
                          draggableId={task.id}
                          index={index}
                          isDragDisabled={!isDragEnabled || mutating || editTaskId === task.id}
                        >
                          {(dragProvided, dragSnapshot) => (
                            <li
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              style={dragProvided.draggableProps.style}
                              className={`task-item ${dragSnapshot.isDragging ? 'dragging' : ''}`}
                              title={`Priority: ${task.priority}, Deadline: ${formatDeadline(task.deadline)}`}
                            >
                              {editTaskId === task.id && editForm ? (
                                <div className="task-edit-form">
                                  <label>
                                    Title
                                    <input
                                      type="text"
                                      value={editForm.title}
                                      onChange={(event) =>
                                        setEditForm((previous) =>
                                          previous
                                            ? {
                                                ...previous,
                                                title: event.target.value,
                                              }
                                            : previous,
                                        )
                                      }
                                      maxLength={120}
                                      aria-label="Edit task title"
                                    />
                                  </label>

                                  <label>
                                    Description
                                    <textarea
                                      value={editForm.description}
                                      onChange={(event) =>
                                        setEditForm((previous) =>
                                          previous
                                            ? {
                                                ...previous,
                                                description: event.target.value,
                                              }
                                            : previous,
                                        )
                                      }
                                      rows={3}
                                      aria-label="Edit task description"
                                    />
                                  </label>

                                  <div className="task-edit-grid">
                                    <label>
                                      Status
                                      <select
                                        value={editForm.status}
                                        onChange={(event) =>
                                          setEditForm((previous) =>
                                            previous
                                              ? {
                                                  ...previous,
                                                  status: event.target.value as TaskStatus,
                                                }
                                              : previous,
                                          )
                                        }
                                        aria-label="Edit task status"
                                      >
                                        {STATUS_ORDER.map((item) => (
                                          <option key={item} value={item}>
                                            {STATUS_LABELS[item]}
                                          </option>
                                        ))}
                                      </select>
                                    </label>

                                    <label>
                                      Priority
                                      <select
                                        value={editForm.priority}
                                        onChange={(event) =>
                                          setEditForm((previous) =>
                                            previous
                                              ? {
                                                  ...previous,
                                                  priority: event.target.value as TaskPriority,
                                                }
                                              : previous,
                                          )
                                        }
                                        aria-label="Edit task priority"
                                      >
                                        {PRIORITY_OPTIONS.map((item) => (
                                          <option key={item} value={item}>
                                            {item[0].toUpperCase() + item.slice(1)}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>

                                  <div className="task-edit-grid">
                                    <label>
                                      Deadline
                                      <input
                                        type="datetime-local"
                                        value={editForm.deadline}
                                        onChange={(event) =>
                                          setEditForm((previous) =>
                                            previous
                                              ? {
                                                  ...previous,
                                                  deadline: event.target.value,
                                                }
                                              : previous,
                                          )
                                        }
                                        aria-label="Edit task deadline"
                                      />
                                    </label>

                                    <label>
                                      Project
                                      <select
                                        value={editForm.project_id}
                                        onChange={(event) =>
                                          setEditForm((previous) =>
                                            previous
                                              ? {
                                                  ...previous,
                                                  project_id: event.target.value,
                                                  assignee_user_id: '',
                                                }
                                              : previous,
                                          )
                                        }
                                        aria-label="Edit task project"
                                      >
                                        {projects.map((project) => (
                                          <option key={project.id} value={project.id}>
                                            {project.name}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>

                                  <div className="task-edit-grid">
                                    <label>
                                      Assignee
                                      <select
                                        value={editForm.assignee_user_id}
                                        onChange={(event) =>
                                          setEditForm((previous) =>
                                            previous
                                              ? {
                                                  ...previous,
                                                  assignee_user_id: event.target.value,
                                                }
                                              : previous,
                                          )
                                        }
                                        aria-label="Edit task assignee"
                                      >
                                        <option value="">Unassigned</option>
                                        {(membersByProjectId[editForm.project_id] ?? []).map((member) => (
                                          <option key={member.user_id} value={member.user_id}>
                                            {member.email ?? 'Unknown member'}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>

                                  <div className="task-item-actions">
                                    <button
                                      type="button"
                                      onClick={() => handleRequestUpdate(task.id)}
                                      disabled={mutating}
                                      title="Save task updates"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={handleCancelEdit}
                                      disabled={mutating}
                                      title="Cancel editing"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      className="danger-button"
                                      onClick={() => handleRequestDelete(task.id)}
                                      disabled={mutating}
                                      title="Delete task"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="task-item-top">
                                    <button
                                      type="button"
                                      className="drag-handle"
                                      {...dragProvided.dragHandleProps}
                                      disabled={!isDragEnabled || mutating}
                                      aria-label={`Drag task ${task.title}`}
                                      title="Drag task"
                                    >
                                      ::
                                    </button>
                                    <div className="task-item-main">
                                      <div className="task-item-row">
                                        <strong>{task.title}</strong>
                                        <span className={`task-priority ${task.priority}`}>
                                          {task.priority}
                                        </span>
                                      </div>
                                      <p className={`task-status-tag status-${task.status}`}>
                                        {STATUS_LABELS[task.status]}
                                      </p>
                                      {task.description ? (
                                        <p className="task-description">{task.description}</p>
                                      ) : null}
                                      <p className="task-assignee">
                                        Assigned to: {formatAssignee(task, membersByProjectId[task.project_id] ?? [])}
                                      </p>
                                      <p className="task-deadline">Deadline: {formatDeadline(task.deadline)}</p>
                                      {task.recurrence_kind !== 'none' ? (
                                        <p className="task-recurrence">{formatRecurrence(task)}</p>
                                      ) : null}
                                    </div>
                                  </div>
                                  <div className="task-item-actions">
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() => handleStartEdit(task)}
                                      disabled={mutating}
                                      title="Edit task details"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="danger-button"
                                      onClick={() => handleRequestDelete(task.id)}
                                      disabled={mutating}
                                      title="Delete task"
                                    >
                                      Delete
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() => setDiscussionTaskId(task.id)}
                                      disabled={mutating}
                                      title="Open discussion and activity"
                                    >
                                      Discuss
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button"
                                      onClick={() => setPlanningTaskId(task.id)}
                                      disabled={mutating}
                                      title="Open subtasks, dependencies, and recurrence"
                                    >
                                      Plan
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button task-calendar-btn"
                                      onClick={() => handleOpenGoogleCalendar(task)}
                                      disabled={mutating || !task.deadline}
                                      title="Add task deadline to Google Calendar"
                                    >
                                      Google
                                    </button>
                                    <button
                                      type="button"
                                      className="secondary-button task-calendar-btn"
                                      onClick={() => handleDownloadIcs(task)}
                                      disabled={mutating}
                                      title="Download ICS calendar file"
                                    >
                                      ICS
                                    </button>
                                  </div>
                                </>
                              )}
                            </li>
                          )}
                        </Draggable>
                      ))}
                      {dropProvided.placeholder}
                    </ul>
                    {hasMoreByStatus[status] ? (
                      <button
                        type="button"
                        className="secondary-button load-more"
                        onClick={() => handleLoadMore(status)}
                        aria-label={`Load more ${STATUS_LABELS[status]} tasks`}
                      >
                        Load more
                      </button>
                    ) : null}
                  </article>
                )}
              </Droppable>
            ))}
          </div>
        </DragDropContext>
        )
      ) : null}

      <ConfirmModal
        isOpen={Boolean(confirmModalMeta)}
        title={confirmModalMeta?.title ?? ''}
        message={confirmModalMeta?.message ?? ''}
        confirmText={confirmModalMeta?.confirmText}
        confirmVariant={confirmModalMeta?.confirmVariant}
        busy={mutating}
        onCancel={handleCancelConfirm}
        onConfirm={() => void handleConfirmAction()}
      />

      {discussionTask ? (
        <TaskDiscussionPanel
          task={discussionTask}
          onClose={() => setDiscussionTaskId(null)}
        />
      ) : null}

      {planningTask ? (
        <TaskPlanningPanel
          task={planningTask}
          onClose={() => setPlanningTaskId(null)}
          onTaskUpdated={(updatedTask) =>
            setTasks((previous) =>
              previous.map((item) => (item.id === updatedTask.id ? updatedTask : item)),
            )
          }
        />
      ) : null}
    </section>
  )
}
