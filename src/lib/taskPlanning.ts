import { supabase } from './supabaseClient'
import {
  createTask,
  updateTask,
  type CreateTaskInput,
  type RecurrenceKind,
  type Task,
  type TaskPriority,
} from './tasks'

export type TaskDependencyTarget = Pick<
  Task,
  'id' | 'project_id' | 'title' | 'status' | 'priority' | 'deadline'
>

export type TaskDependency = {
  id: string
  task_id: string
  depends_on_task_id: string
  created_by: string | null
  created_at: string
  depends_on_task: TaskDependencyTarget | null
}

export type CreateSubtaskInput = {
  title: string
  description?: string | null
  priority?: TaskPriority
  deadline?: string | null
}

type TaskDependencyRow = Omit<TaskDependency, 'depends_on_task'> & {
  depends_on_task: TaskDependencyTarget | TaskDependencyTarget[] | null
}

type SaveRecurrenceInput = {
  recurrence_kind: RecurrenceKind
  recurrence_interval: number
  recurrence_end_at?: string | null
}

function assertTaskId(taskId: string) {
  if (!taskId) {
    throw new Error('Task id is required.')
  }
}

function normalizeDependencyTask(
  value: TaskDependencyTarget | TaskDependencyTarget[] | null,
): TaskDependencyTarget | null {
  if (!value) {
    return null
  }

  if (Array.isArray(value)) {
    return value[0] ?? null
  }

  return value
}

async function requireUserId() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error) {
    throw new Error(error.message)
  }

  if (!user) {
    throw new Error('You must be logged in to perform this action.')
  }

  return user.id
}

export async function fetchSubtasks(parentTaskId: string) {
  assertTaskId(parentTaskId)

  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('parent_task_id', parentTaskId)
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as Task[]
}

export async function createSubtask(parentTask: Pick<Task, 'id' | 'project_id'>, input: CreateSubtaskInput) {
  const payload: CreateTaskInput = {
    project_id: parentTask.project_id,
    parent_task_id: parentTask.id,
    title: input.title,
    description: input.description ?? null,
    priority: input.priority ?? 'medium',
    deadline: input.deadline ?? null,
  }

  return createTask(payload)
}

export async function fetchTaskDependencies(taskId: string) {
  assertTaskId(taskId)

  const { data, error } = await supabase
    .from('task_dependencies')
    .select(
      `
      id,
      task_id,
      depends_on_task_id,
      created_by,
      created_at,
      depends_on_task:depends_on_task_id (
        id,
        project_id,
        title,
        status,
        priority,
        deadline
      )
      `,
    )
    .eq('task_id', taskId)
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return ((data ?? []) as TaskDependencyRow[]).map((row) => ({
    ...row,
    depends_on_task: normalizeDependencyTask(row.depends_on_task),
  })) as TaskDependency[]
}

export async function fetchDependencyCandidates(task: Pick<Task, 'id' | 'project_id'>) {
  const { data, error } = await supabase
    .from('tasks')
    .select('id, project_id, title, status, priority, deadline')
    .eq('project_id', task.project_id)
    .neq('id', task.id)
    .is('parent_task_id', null)
    .order('created_at', { ascending: false })
    .limit(200)

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as TaskDependencyTarget[]
}

export async function addTaskDependency(taskId: string, dependsOnTaskId: string) {
  assertTaskId(taskId)
  assertTaskId(dependsOnTaskId)

  if (taskId === dependsOnTaskId) {
    throw new Error('A task cannot depend on itself.')
  }

  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('task_dependencies')
    .insert({
      task_id: taskId,
      depends_on_task_id: dependsOnTaskId,
      created_by: userId,
    })
    .select(
      `
      id,
      task_id,
      depends_on_task_id,
      created_by,
      created_at,
      depends_on_task:depends_on_task_id (
        id,
        project_id,
        title,
        status,
        priority,
        deadline
      )
      `,
    )
    .single()

  if (error) {
    throw new Error(error.message)
  }

  const row = data as TaskDependencyRow
  return {
    ...row,
    depends_on_task: normalizeDependencyTask(row.depends_on_task),
  } as TaskDependency
}

export async function removeTaskDependency(dependencyId: string) {
  if (!dependencyId) {
    throw new Error('Dependency id is required.')
  }

  const { error } = await supabase.from('task_dependencies').delete().eq('id', dependencyId)
  if (error) {
    throw new Error(error.message)
  }
}

export async function saveTaskRecurrence(taskId: string, input: SaveRecurrenceInput) {
  assertTaskId(taskId)

  const recurrenceInterval = Number(input.recurrence_interval)
  if (!Number.isInteger(recurrenceInterval) || recurrenceInterval < 1) {
    throw new Error('Recurrence interval must be a whole number greater than 0.')
  }

  const endAt = input.recurrence_end_at ?? null
  if (endAt && Number.isNaN(new Date(endAt).getTime())) {
    throw new Error('Recurrence end date is invalid.')
  }

  return updateTask(taskId, {
    recurrence_kind: input.recurrence_kind,
    recurrence_interval: recurrenceInterval,
    recurrence_end_at: endAt,
  })
}
