import { supabase } from './supabaseClient'

export type NotificationType =
  | 'task_status_changed'
  | 'task_comment_added'
  | 'deadline_reminder'
  | 'task_overdue'
  | 'project_invite'

export type TaskNotification = {
  id: string
  user_id: string
  task_id: string | null
  type: NotificationType
  title: string
  body: string
  metadata: Record<string, unknown>
  is_read: boolean
  read_at: string | null
  dedupe_key: string | null
  created_at: string
}

export type NotificationPreferences = {
  user_id: string
  in_app_enabled: boolean
  email_enabled: boolean
  push_enabled: boolean
  reminder_window_hours: number
  overdue_digest_enabled: boolean
  created_at: string
  updated_at: string
}

export type DeadlineReminderJobRun = {
  id: number
  queued_count: number
  window_hours: number | null
  triggered_by: string | null
  created_at: string
}

type SaveNotificationPreferencesInput = Partial<
  Pick<
    NotificationPreferences,
    'in_app_enabled' | 'email_enabled' | 'push_enabled' | 'reminder_window_hours' | 'overdue_digest_enabled'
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

async function ensurePreferences(userId: string) {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw new Error(error.message)
  }

  if (data) {
    return data as NotificationPreferences
  }

  const { data: inserted, error: insertError } = await supabase
    .from('notification_preferences')
    .insert({ user_id: userId })
    .select('*')
    .single()

  if (insertError) {
    throw new Error(insertError.message)
  }

  return inserted as NotificationPreferences
}

export async function fetchNotificationPreferences() {
  const userId = await requireUserId()
  return ensurePreferences(userId)
}

export async function saveNotificationPreferences(input: SaveNotificationPreferencesInput) {
  const userId = await requireUserId()
  if (
    input.reminder_window_hours !== undefined &&
    (!Number.isInteger(input.reminder_window_hours) ||
      input.reminder_window_hours < 1 ||
      input.reminder_window_hours > 168)
  ) {
    throw new Error('Reminder window must be a whole number between 1 and 168.')
  }

  const { data, error } = await supabase
    .from('notification_preferences')
    .upsert(
      {
        user_id: userId,
        ...input,
      },
      { onConflict: 'user_id' },
    )
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as NotificationPreferences
}

export async function fetchNotifications(options?: { unreadOnly?: boolean; limit?: number }) {
  const userId = await requireUserId()

  let query = supabase
    .from('task_notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(options?.limit ?? 50)

  if (options?.unreadOnly) {
    query = query.eq('is_read', false)
  }

  const { data, error } = await query
  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as TaskNotification[]
}

export async function markNotificationRead(notificationId: string) {
  const userId = await requireUserId()
  if (!notificationId) {
    throw new Error('Notification id is required.')
  }

  const { data, error } = await supabase
    .from('task_notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('id', notificationId)
    .eq('user_id', userId)
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as TaskNotification
}

export async function markAllNotificationsRead() {
  const userId = await requireUserId()

  const { error } = await supabase
    .from('task_notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('user_id', userId)
    .eq('is_read', false)

  if (error) {
    throw new Error(error.message)
  }
}

export async function deleteNotification(notificationId: string) {
  const userId = await requireUserId()
  if (!notificationId) {
    throw new Error('Notification id is required.')
  }

  const { error } = await supabase
    .from('task_notifications')
    .delete()
    .eq('id', notificationId)
    .eq('user_id', userId)

  if (error) {
    throw new Error(error.message)
  }
}

export async function runDeadlineReminderSweep(reminderWindowHours?: number) {
  if (
    reminderWindowHours !== undefined &&
    (!Number.isInteger(reminderWindowHours) || reminderWindowHours < 1 || reminderWindowHours > 168)
  ) {
    throw new Error('Reminder window must be a whole number between 1 and 168.')
  }

  const rpcArgs = {
    p_window_hours: reminderWindowHours ?? null,
  }

  const { data, error } = await supabase.rpc('run_deadline_reminder_job', rpcArgs)

  if (!error) {
    return Number(data ?? 0)
  }

  const missingFunction =
    error.message.includes('run_deadline_reminder_job') &&
    (error.message.includes('does not exist') || error.message.includes('schema cache'))

  if (!missingFunction) {
    throw new Error(error.message)
  }

  const { data: fallbackData, error: fallbackError } = await supabase.rpc(
    'enqueue_deadline_notifications',
    rpcArgs,
  )

  if (fallbackError) {
    throw new Error(fallbackError.message)
  }

  return Number(fallbackData ?? 0)
}

export async function fetchDeadlineReminderJobRuns(limit = 12) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : 12

  const { data, error } = await supabase
    .from('deadline_reminder_job_runs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(safeLimit)

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as DeadlineReminderJobRun[]
}
