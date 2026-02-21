import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { acceptProjectInvite } from '../lib/collaboration'
import { supabase } from '../lib/supabaseClient'
import {
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type TaskNotification,
} from '../lib/notifications'
import './NotificationCenter.css'

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

function statusLabel(notification: TaskNotification) {
  switch (notification.type) {
    case 'task_status_changed':
      return 'Status'
    case 'task_comment_added':
      return 'Comment'
    case 'deadline_reminder':
      return 'Reminder'
    case 'task_overdue':
      return 'Overdue'
    case 'project_invite':
      return 'Invite'
    default:
      return 'Update'
  }
}

function getInviteToken(notification: TaskNotification) {
  const token = notification.metadata?.['invite_token']
  if (typeof token !== 'string') {
    return null
  }
  const normalized = token.trim()
  return normalized ? normalized : null
}

export function NotificationCenter() {
  const { user } = useAuth()
  const toast = useToast()
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notifications, setNotifications] = useState<TaskNotification[]>([])
  const containerRef = useRef<HTMLDivElement | null>(null)

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.is_read).length,
    [notifications],
  )

  const loadNotifications = async () => {
    setLoading(true)
    try {
      const data = await fetchNotifications({ limit: 60 })
      setNotifications(data)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadNotifications(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadNotifications()
  }, [])

  useEffect(() => {
    if (!user?.id) {
      return
    }

    const channel = supabase
      .channel(`notification-live-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_notifications',
          filter: `user_id=eq.${user.id}`,
        },
        async () => {
          const data = await fetchNotifications({ limit: 60 })
          setNotifications(data)
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user?.id])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current) {
        return
      }

      const target = event.target as Node
      if (!containerRef.current.contains(target)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [isOpen])

  const handleMarkRead = async (notification: TaskNotification) => {
    if (notification.is_read) {
      return
    }

    setSaving(true)
    try {
      const updated = await markNotificationRead(notification.id)
      setNotifications((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      )
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleMarkRead(notification),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  const handleMarkAllRead = async () => {
    if (!unreadCount) {
      return
    }

    setSaving(true)
    try {
      await markAllNotificationsRead()
      setNotifications((previous) =>
        previous.map((item) =>
          item.is_read
            ? item
            : {
                ...item,
                is_read: true,
                read_at: item.read_at ?? new Date().toISOString(),
              },
        ),
      )
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleMarkAllRead(),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (notificationId: string) => {
    setSaving(true)
    try {
      await deleteNotification(notificationId)
      setNotifications((previous) => previous.filter((item) => item.id !== notificationId))
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleDelete(notificationId),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  const handleAcceptInvite = async (notification: TaskNotification) => {
    const inviteToken = getInviteToken(notification)
    if (!inviteToken) {
      toast.error('Invite token missing. Please use Projects > My Invites.')
      return
    }

    setSaving(true)
    try {
      const acceptedInvite = await acceptProjectInvite(inviteToken)
      setNotifications((previous) => previous.filter((item) => item.id !== notification.id))
      toast.success('Invite accepted. Open Projects tab to see the shared project.')
      window.dispatchEvent(
        new CustomEvent('project-invite-accepted', {
          detail: { projectId: acceptedInvite.project_id },
        }),
      )
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleAcceptInvite(notification),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="notification-center" ref={containerRef}>
      <button
        type="button"
        className="secondary-button notification-toggle"
        onClick={() => setIsOpen((value) => !value)}
        aria-expanded={isOpen}
        aria-label="Open notifications"
      >
        Notifications
        <span className={`notification-badge ${unreadCount ? 'unread' : ''}`} aria-hidden="true">
          {unreadCount}
        </span>
      </button>

      {isOpen ? (
        <section className="notification-panel" role="dialog" aria-label="Notification center">
          <header className="notification-header">
            <div>
              <h3>Notifications</h3>
              <p>{unreadCount} unread</p>
            </div>
            <div className="notification-header-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => void loadNotifications()}
                disabled={loading || saving}
              >
                Refresh
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleMarkAllRead()}
                disabled={saving || !unreadCount}
              >
                Mark all read
              </button>
            </div>
          </header>

          {loading ? <p className="status-message compact">Loading notifications...</p> : null}

          <ul className="notification-list">
            {notifications.map((notification) => (
              <li
                key={notification.id}
                className={`notification-item ${notification.is_read ? 'read' : 'unread'}`}
              >
                <button
                  type="button"
                  className="notification-item-main"
                  onClick={() => void handleMarkRead(notification)}
                  disabled={saving}
                >
                  <div className="notification-item-meta">
                    <span className={`notification-type ${notification.type}`}>
                      {statusLabel(notification)}
                    </span>
                    <span>{formatDate(notification.created_at)}</span>
                  </div>
                  <strong>{notification.title}</strong>
                  <p>{notification.body}</p>
                </button>
                <div className="notification-item-actions">
                  {notification.type === 'project_invite' ? (
                    <button
                      type="button"
                      onClick={() => void handleAcceptInvite(notification)}
                      disabled={saving || !getInviteToken(notification) || notification.is_read}
                    >
                      {notification.is_read ? 'Accepted' : 'Accept'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="secondary-button notification-delete"
                    onClick={() => void handleDelete(notification.id)}
                    disabled={saving}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
            {!loading && notifications.length === 0 ? (
              <li className="task-empty">No notifications yet.</li>
            ) : null}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
