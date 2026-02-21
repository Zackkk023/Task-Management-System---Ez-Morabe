import { supabase } from './supabaseClient'

export type TaskStatus = 'pending' | 'in-progress' | 'completed'
export type TaskPriority = 'low' | 'medium' | 'high'
export type RecurrenceKind = 'none' | 'daily' | 'weekly' | 'monthly'

export type Task = {
  id: string
  user_id: string
  assignee_user_id: string | null
  project_id: string
  parent_task_id: string | null
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  deadline: string | null
  recurrence_kind: RecurrenceKind
  recurrence_interval: number
  recurrence_end_at: string | null
  next_due_at: string | null
  created_at: string
  updated_at: string
}

export type FetchTasksFilters = {
  projectId?: string
  parentTaskId?: string | null
  status?: TaskStatus
  priority?: TaskPriority
}

export type CreateTaskInput = {
  project_id: string
  assignee_user_id?: string | null
  parent_task_id?: string | null
  title: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  deadline?: string | null
  recurrence_kind?: RecurrenceKind
  recurrence_interval?: number
  recurrence_end_at?: string | null
}

export type UpdateTaskInput = Partial<
  Pick<
    Task,
    | 'project_id'
    | 'assignee_user_id'
    | 'parent_task_id'
    | 'title'
    | 'description'
    | 'status'
    | 'priority'
    | 'deadline'
    | 'recurrence_kind'
    | 'recurrence_interval'
    | 'recurrence_end_at'
  >
>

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

export async function fetchTasksForCurrentUser(filters: FetchTasksFilters = {}) {
  await requireUserId()

  let query = supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false })

  if (filters.projectId) {
    query = query.eq('project_id', filters.projectId)
  }
  if (filters.parentTaskId === null) {
    query = query.is('parent_task_id', null)
  }
  if (filters.parentTaskId) {
    query = query.eq('parent_task_id', filters.parentTaskId)
  }
  if (filters.status) {
    query = query.eq('status', filters.status)
  }
  if (filters.priority) {
    query = query.eq('priority', filters.priority)
  }

  const { data, error } = await query
  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as Task[]
}

export async function createTask(input: CreateTaskInput) {
  const userId = await requireUserId()

  const title = input.title.trim()
  if (!title) {
    throw new Error('Task title is required.')
  }

  const recurrenceInterval = input.recurrence_interval ?? 1
  if (!Number.isInteger(recurrenceInterval) || recurrenceInterval < 1) {
    throw new Error('Recurrence interval must be at least 1.')
  }

  const payload = {
    user_id: userId,
    project_id: input.project_id,
    assignee_user_id: input.assignee_user_id ?? userId,
    parent_task_id: input.parent_task_id ?? null,
    title,
    description: input.description ?? null,
    status: input.status ?? 'pending',
    priority: input.priority ?? 'medium',
    deadline: input.deadline ?? null,
    recurrence_kind: input.recurrence_kind ?? 'none',
    recurrence_interval: recurrenceInterval,
    recurrence_end_at: input.recurrence_end_at ?? null,
  }

  const { data, error } = await supabase.from('tasks').insert(payload).select('*').single()
  if (error) {
    throw new Error(error.message)
  }

  return data as Task
}

export async function updateTask(taskId: string, input: UpdateTaskInput) {
  await requireUserId()
  const patch: UpdateTaskInput = {}

  if (input.project_id !== undefined) {
    patch.project_id = input.project_id
  }
  if (input.assignee_user_id !== undefined) {
    patch.assignee_user_id = input.assignee_user_id
  }
  if (input.parent_task_id !== undefined) {
    patch.parent_task_id = input.parent_task_id
  }
  if (input.title !== undefined) {
    patch.title = input.title
  }
  if (input.description !== undefined) {
    patch.description = input.description
  }
  if (input.status !== undefined) {
    patch.status = input.status
  }
  if (input.priority !== undefined) {
    patch.priority = input.priority
  }
  if (input.deadline !== undefined) {
    patch.deadline = input.deadline
  }
  if (input.recurrence_kind !== undefined) {
    patch.recurrence_kind = input.recurrence_kind
  }
  if (input.recurrence_interval !== undefined) {
    patch.recurrence_interval = input.recurrence_interval
  }
  if (input.recurrence_end_at !== undefined) {
    patch.recurrence_end_at = input.recurrence_end_at
  }

  if (!Object.keys(patch).length) {
    throw new Error('No fields provided for update.')
  }

  if (patch.title !== undefined) {
    const trimmed = patch.title.trim()
    if (!trimmed) {
      throw new Error('Task title cannot be empty.')
    }
    patch.title = trimmed
  }

  if (
    patch.recurrence_interval !== undefined &&
    (!Number.isInteger(patch.recurrence_interval) || patch.recurrence_interval < 1)
  ) {
    throw new Error('Recurrence interval must be a whole number greater than 0.')
  }

  const { data, error } = await supabase
    .from('tasks')
    .update(patch)
    .eq('id', taskId)
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as Task
}

export async function deleteTask(taskId: string) {
  await requireUserId()

  const { count, error } = await supabase
    .from('tasks')
    .delete({ count: 'exact' })
    .eq('id', taskId)

  if (error) {
    throw new Error(error.message)
  }

  if (!count) {
    throw new Error('Task not found or not permitted.')
  }
}
