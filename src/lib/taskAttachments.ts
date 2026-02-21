import { supabase } from './supabaseClient'
import type { Task } from './tasks'

export type TaskAttachment = {
  id: string
  task_id: string
  project_id: string
  uploaded_by: string | null
  uploaded_by_email: string | null
  storage_path: string
  file_name: string
  mime_type: string | null
  file_size: number
  created_at: string
}

function sanitizeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
}

function requireTask(task: Pick<Task, 'id' | 'project_id'>) {
  if (!task.id || !task.project_id) {
    throw new Error('Task and project are required.')
  }
}

export async function fetchTaskAttachments(taskId: string) {
  if (!taskId) {
    throw new Error('Task id is required.')
  }

  const { data, error } = await supabase
    .from('task_attachments')
    .select('*')
    .eq('task_id', taskId)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as TaskAttachment[]
}

export async function uploadTaskAttachment(task: Pick<Task, 'id' | 'project_id'>, file: File) {
  requireTask(task)
  if (!file) {
    throw new Error('File is required.')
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

  const safeFileName = sanitizeFileName(file.name)
  const storagePath = `${task.project_id}/${task.id}/${user.id}-${Date.now()}-${safeFileName}`

  const { error: uploadError } = await supabase.storage.from('task-files').upload(storagePath, file, {
    cacheControl: '3600',
    upsert: false,
  })
  if (uploadError) {
    throw new Error(uploadError.message)
  }

  const { data, error } = await supabase
    .from('task_attachments')
    .insert({
      task_id: task.id,
      project_id: task.project_id,
      uploaded_by: user.id,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || null,
      file_size: file.size,
    })
    .select('*')
    .single()

  if (error) {
    await supabase.storage.from('task-files').remove([storagePath])
    throw new Error(error.message)
  }

  return data as TaskAttachment
}

export async function getTaskAttachmentDownloadUrl(storagePath: string, expiresInSeconds = 120) {
  if (!storagePath) {
    throw new Error('Attachment path is required.')
  }

  const { data, error } = await supabase.storage
    .from('task-files')
    .createSignedUrl(storagePath, expiresInSeconds)

  if (error) {
    throw new Error(error.message)
  }

  return data.signedUrl
}

export async function deleteTaskAttachment(attachment: Pick<TaskAttachment, 'id' | 'storage_path'>) {
  if (!attachment.id || !attachment.storage_path) {
    throw new Error('Attachment id and path are required.')
  }

  const { error: rowError } = await supabase
    .from('task_attachments')
    .delete()
    .eq('id', attachment.id)

  if (rowError) {
    throw new Error(rowError.message)
  }

  const { error: storageError } = await supabase.storage
    .from('task-files')
    .remove([attachment.storage_path])

  if (storageError) {
    throw new Error(storageError.message)
  }
}
