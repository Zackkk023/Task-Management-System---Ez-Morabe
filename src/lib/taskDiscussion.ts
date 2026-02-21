import { supabase } from './supabaseClient'

export type TaskComment = {
  id: string
  task_id: string
  user_id: string
  user_email: string | null
  body: string
  created_at: string
  updated_at: string
}

export type TaskActivity = {
  id: number
  task_id: string
  actor_id: string | null
  actor_email: string | null
  action: string
  meta: Record<string, unknown>
  created_at: string
}

function assertTask(taskId: string) {
  if (!taskId) {
    throw new Error('Task id is required.')
  }
}

export async function fetchTaskComments(taskId: string) {
  assertTask(taskId)

  const { data, error } = await supabase
    .from('task_comments')
    .select('*')
    .eq('task_id', taskId)
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as TaskComment[]
}

export async function addTaskComment(taskId: string, body: string) {
  assertTask(taskId)
  const trimmed = body.trim()

  if (!trimmed) {
    throw new Error('Comment cannot be empty.')
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError) {
    throw new Error(userError.message)
  }

  if (!user) {
    throw new Error('You must be logged in.')
  }

  const { data, error } = await supabase
    .from('task_comments')
    .insert({
      task_id: taskId,
      user_id: user.id,
      body: trimmed,
    })
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as TaskComment
}

export async function deleteTaskComment(taskId: string, commentId: string) {
  assertTask(taskId)

  const { error } = await supabase
    .from('task_comments')
    .delete()
    .eq('id', commentId)
    .eq('task_id', taskId)

  if (error) {
    throw new Error(error.message)
  }
}

export async function fetchTaskActivity(taskId: string, limit = 50) {
  assertTask(taskId)

  const { data, error } = await supabase
    .from('task_activity')
    .select('*')
    .eq('task_id', taskId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as TaskActivity[]
}
