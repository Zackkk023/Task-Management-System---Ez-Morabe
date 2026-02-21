import { useEffect, useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import {
  fetchDeadlineReminderJobRuns,
  fetchNotificationPreferences,
  runDeadlineReminderSweep,
  saveNotificationPreferences,
  type DeadlineReminderJobRun,
  type NotificationPreferences,
} from '../lib/notifications'
import './NotificationPreferences.css'

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

type PreferenceForm = Pick<
  NotificationPreferences,
  'in_app_enabled' | 'email_enabled' | 'push_enabled' | 'reminder_window_hours' | 'overdue_digest_enabled'
>

function toForm(preferences: NotificationPreferences): PreferenceForm {
  return {
    in_app_enabled: preferences.in_app_enabled,
    email_enabled: preferences.email_enabled,
    push_enabled: preferences.push_enabled,
    reminder_window_hours: preferences.reminder_window_hours,
    overdue_digest_enabled: preferences.overdue_digest_enabled,
  }
}

export function NotificationPreferences() {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [jobRuns, setJobRuns] = useState<DeadlineReminderJobRun[]>([])
  const [form, setForm] = useState<PreferenceForm>({
    in_app_enabled: true,
    email_enabled: false,
    push_enabled: false,
    reminder_window_hours: 24,
    overdue_digest_enabled: true,
  })

  const loadJobRuns = async () => {
    try {
      const runs = await fetchDeadlineReminderJobRuns()
      setJobRuns(runs)
    } catch {
      setJobRuns([])
    }
  }

  const loadPreferences = async () => {
    setLoading(true)
    try {
      const preferences = await fetchNotificationPreferences()
      setForm(toForm(preferences))
      await loadJobRuns()
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadPreferences(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPreferences()
  }, [])

  const savePreferences = async () => {
    setSaving(true)

    try {
      const saved = await saveNotificationPreferences(form)
      setForm(toForm(saved))
      toast.success('Notification preferences saved.')
      return true
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void savePreferences(),
        },
      })
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await savePreferences()
  }

  const handleRunSweep = async () => {
    setSaving(true)
    try {
      const inserted = await runDeadlineReminderSweep(form.reminder_window_hours)
      toast.success(`Reminder check completed. ${inserted} notification(s) queued.`)
      await loadJobRuns()
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleRunSweep(),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="notification-preferences-card" aria-label="Notification preferences">
      <h3>Notifications & Reminders</h3>
      <p className="field-hint">
        Configure delivery channels and reminder windows. Use the manual check button to generate
        deadline notifications immediately.
      </p>

      {loading ? <p className="status-message compact">Loading notification settings...</p> : null}

      <form className="notification-preferences-form" onSubmit={handleSave}>
        <label className="check-row">
          <input
            type="checkbox"
            checked={form.in_app_enabled}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                in_app_enabled: event.target.checked,
              }))
            }
          />
          In-app notifications
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={form.email_enabled}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                email_enabled: event.target.checked,
              }))
            }
          />
          Email reminders
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={form.push_enabled}
            onChange={(event) =>
              setForm((previous) => ({
                ...previous,
                push_enabled: event.target.checked,
              }))
            }
          />
          Push notifications
        </label>

        <div className="notification-preferences-grid">
          <label>
            Reminder window (hours)
            <input
              type="number"
              min={1}
              max={168}
              step={1}
              value={form.reminder_window_hours}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  reminder_window_hours: Number(event.target.value),
                }))
              }
            />
          </label>

          <label className="check-row check-inline">
            <input
              type="checkbox"
              checked={form.overdue_digest_enabled}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  overdue_digest_enabled: event.target.checked,
                }))
              }
            />
            Daily overdue alerts
          </label>
        </div>

        <div className="notification-actions">
          <button type="submit" disabled={loading || saving}>
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void handleRunSweep()}
            disabled={loading || saving}
          >
            Run reminder check now
          </button>
        </div>
      </form>

      <article className="job-runs-card" aria-label="Recent reminder job runs">
        <header className="job-runs-header">
          <h4>Recent Reminder Jobs</h4>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void loadJobRuns()}
            disabled={loading || saving}
          >
            Refresh jobs
          </button>
        </header>
        {jobRuns.length === 0 ? (
          <p className="task-empty">No reminder jobs have been recorded yet.</p>
        ) : (
          <ul className="job-runs-list">
            {jobRuns.map((run) => (
              <li key={run.id} className="job-runs-item">
                <strong>{run.queued_count} queued</strong>
                <span>
                  Window: {run.window_hours ?? form.reminder_window_hours}h, at{' '}
                  {formatDate(run.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  )
}
