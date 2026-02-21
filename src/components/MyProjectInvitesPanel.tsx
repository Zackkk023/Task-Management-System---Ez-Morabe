import { useEffect, useState } from 'react'
import { useToast } from '../context/ToastContext'
import {
  acceptProjectInvite,
  fetchMyProjectInvites,
  type ProjectInvite,
} from '../lib/collaboration'
import './MyProjectInvitesPanel.css'

type MyProjectInvitesPanelProps = {
  onInviteAccepted?: () => void
}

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

export function MyProjectInvitesPanel({ onInviteAccepted }: MyProjectInvitesPanelProps) {
  const toast = useToast()
  const [invites, setInvites] = useState<ProjectInvite[]>([])
  const [loading, setLoading] = useState(true)
  const [savingToken, setSavingToken] = useState<string | null>(null)

  const loadInvites = async () => {
    setLoading(true)
    try {
      const nextInvites = await fetchMyProjectInvites()
      setInvites(nextInvites)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadInvites(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadInvites()
  }, [])

  const handleAcceptInvite = async (invite: ProjectInvite) => {
    setSavingToken(invite.token)
    try {
      await acceptProjectInvite(invite.token)
      setInvites((previous) => previous.filter((item) => item.id !== invite.id))
      toast.success(`Joined project ${invite.project_name ?? invite.project_id}.`)
      onInviteAccepted?.()
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleAcceptInvite(invite),
        },
      })
    } finally {
      setSavingToken(null)
    }
  }

  return (
    <section className="my-invites-card" aria-label="My project invites">
      <header className="my-invites-header">
        <div>
          <h2>My Invites</h2>
          <p>Accept team invites sent to your account email.</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void loadInvites()}>
          Refresh
        </button>
      </header>

      {loading ? <p className="status-message compact">Loading invites...</p> : null}
      {!loading && invites.length === 0 ? <p className="task-empty">No pending invites.</p> : null}

      <ul className="my-invites-list">
        {invites.map((invite) => (
          <li key={invite.id} className="my-invites-item">
            <div>
              <strong>{invite.project_name ?? invite.project_id}</strong>
              <p>Role: {invite.role}</p>
              <p>Expires: {formatDate(invite.expires_at)}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleAcceptInvite(invite)}
              disabled={savingToken === invite.token}
            >
              {savingToken === invite.token ? 'Accepting...' : 'Accept'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
