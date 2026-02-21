import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { supabase } from '../lib/supabaseClient'
import {
  deleteTaskAttachment,
  fetchTaskAttachments,
  getTaskAttachmentDownloadUrl,
  uploadTaskAttachment,
  type TaskAttachment,
} from '../lib/taskAttachments'
import {
  addTaskComment,
  deleteTaskComment,
  fetchTaskActivity,
  fetchTaskComments,
  type TaskActivity,
  type TaskComment,
} from '../lib/taskDiscussion'
import type { Task } from '../lib/tasks'
import './TaskDiscussionPanel.css'

type TaskDiscussionPanelProps = {
  task: Task
  onClose: () => void
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function actorLabel(actorEmail: string | null, actorId: string | null) {
  if (actorEmail?.trim()) {
    return actorEmail
  }
  if (!actorId) {
    return 'System'
  }
  return 'Unknown user'
}

function activityLabel(action: string) {
  switch (action) {
    case 'task_created':
      return 'Task created'
    case 'task_updated':
      return 'Task updated'
    case 'task_status_changed':
      return 'Status changed'
    case 'task_assignee_changed':
      return 'Assignee changed'
    case 'task_deleted':
      return 'Task deleted'
    case 'comment_added':
      return 'Comment added'
    case 'comment_updated':
      return 'Comment edited'
    case 'comment_deleted':
      return 'Comment deleted'
    default:
      return action
  }
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

export function TaskDiscussionPanel({ task, onClose }: TaskDiscussionPanelProps) {
  const { user } = useAuth()
  const toast = useToast()
  const [comments, setComments] = useState<TaskComment[]>([])
  const [activity, setActivity] = useState<TaskActivity[]>([])
  const [commentBody, setCommentBody] = useState('')
  const [attachments, setAttachments] = useState<TaskAttachment[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const taskId = task.id
  const canSubmit = useMemo(() => commentBody.trim().length > 0, [commentBody])

  const loadData = async () => {
    setLoading(true)

    try {
      const [nextComments, nextActivity] = await Promise.all([
        fetchTaskComments(taskId),
        fetchTaskActivity(taskId),
      ])
      setComments(nextComments)
      setActivity(nextActivity)
      const nextAttachments = await fetchTaskAttachments(taskId)
      setAttachments(nextAttachments)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadData(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [taskId])

  useEffect(() => {
    const channel = supabase
      .channel(`task-discussion-${taskId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_comments', filter: `task_id=eq.${taskId}` },
        async () => {
          const nextComments = await fetchTaskComments(taskId)
          setComments(nextComments)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_activity', filter: `task_id=eq.${taskId}` },
        async () => {
          const nextActivity = await fetchTaskActivity(taskId)
          setActivity(nextActivity)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_attachments', filter: `task_id=eq.${taskId}` },
        async () => {
          const nextAttachments = await fetchTaskAttachments(taskId)
          setAttachments(nextAttachments)
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [taskId])

  const handleSubmitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) {
      return
    }

    setSaving(true)
    try {
      const created = await addTaskComment(taskId, commentBody)
      setComments((previous) => [...previous, created])
      setCommentBody('')
      toast.success('Comment posted.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteComment = async (comment: TaskComment) => {
    const confirmed = window.confirm('Delete this comment?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    try {
      await deleteTaskComment(taskId, comment.id)
      setComments((previous) => previous.filter((item) => item.id !== comment.id))
      toast.success('Comment deleted.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleUploadAttachment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const input = form.elements.namedItem('task-attachment-file') as HTMLInputElement | null
    const file = input?.files?.[0]
    if (!file) {
      toast.error('Choose a file first.')
      return
    }

    setSaving(true)
    try {
      const uploaded = await uploadTaskAttachment(task, file)
      setAttachments((previous) => [uploaded, ...previous])
      form.reset()
      toast.success('Attachment uploaded.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleOpenAttachment = async (attachment: TaskAttachment) => {
    setSaving(true)
    try {
      const signedUrl = await getTaskAttachmentDownloadUrl(attachment.storage_path)
      window.open(signedUrl, '_blank', 'noopener,noreferrer')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteAttachment = async (attachment: TaskAttachment) => {
    const confirmed = window.confirm(`Delete attachment ${attachment.file_name}?`)
    if (!confirmed) {
      return
    }

    setSaving(true)
    try {
      await deleteTaskAttachment(attachment)
      setAttachments((previous) => previous.filter((item) => item.id !== attachment.id))
      toast.success('Attachment deleted.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="discussion-card" aria-label={`Discussion for ${task.title}`}>
      <header className="discussion-header">
        <div>
          <h3>Discussion & Activity</h3>
          <p>{task.title}</p>
        </div>
        <button type="button" className="secondary-button" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="discussion-grid">
        <article className="discussion-column">
          <h4>Comments</h4>
          <form className="comment-form" onSubmit={handleSubmitComment}>
            <textarea
              value={commentBody}
              onChange={(event) => setCommentBody(event.target.value)}
              placeholder="Write a comment..."
              rows={3}
              aria-label="Comment text"
              required
            />
            <button type="submit" disabled={saving || !canSubmit}>
              {saving ? 'Posting...' : 'Post comment'}
            </button>
          </form>

          {loading ? <p className="status-message compact">Loading comments...</p> : null}
          <ul className="discussion-list">
            {comments.map((comment) => (
              <li key={comment.id} className="discussion-item">
                <div className="discussion-item-meta">
                  <strong>{comment.user_email ?? 'Unknown user'}</strong>
                  <span>{formatDate(comment.created_at)}</span>
                </div>
                <p>{comment.body}</p>
                {comment.user_id === user?.id ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void handleDeleteComment(comment)}
                    disabled={saving}
                  >
                    Delete
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </article>

        <article className="discussion-column">
          <h4>Activity Log</h4>
          {loading ? <p className="status-message compact">Loading activity...</p> : null}
          <ul className="discussion-list">
            {activity.map((entry) => (
              <li key={entry.id} className="discussion-item">
                <div className="discussion-item-meta">
                  <strong>{activityLabel(entry.action)}</strong>
                  <span>{formatDate(entry.created_at)}</span>
                </div>
                <p>Actor: {actorLabel(entry.actor_email, entry.actor_id)}</p>
              </li>
            ))}
          </ul>
        </article>
      </div>

      <article className="discussion-column attachment-column">
        <h4>Attachments</h4>
        <form className="comment-form" onSubmit={handleUploadAttachment}>
          <input
            name="task-attachment-file"
            type="file"
            aria-label="Upload task attachment"
            required
          />
          <button type="submit" disabled={saving}>
            {saving ? 'Uploading...' : 'Upload file'}
          </button>
        </form>

        {loading ? <p className="status-message compact">Loading attachments...</p> : null}
        <ul className="discussion-list">
          {attachments.map((attachment) => (
            <li key={attachment.id} className="discussion-item">
              <div className="discussion-item-meta">
                <strong>{attachment.file_name}</strong>
                <span>{formatDate(attachment.created_at)}</span>
              </div>
              <p>By: {attachment.uploaded_by_email ?? 'Unknown user'}</p>
              <div className="task-item-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void handleOpenAttachment(attachment)}
                  disabled={saving}
                >
                  Open
                </button>
                {attachment.uploaded_by === user?.id ? (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => void handleDeleteAttachment(attachment)}
                    disabled={saving}
                  >
                    Delete
                  </button>
                ) : null}
              </div>
            </li>
          ))}
          {!loading && attachments.length === 0 ? <li className="task-empty">No attachments yet.</li> : null}
        </ul>
      </article>
    </section>
  )
}
