import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import {
  fetchProjectInvites,
  fetchProjectMembers,
  inviteProjectMember,
  removeProjectMember,
  updateProjectMemberRole,
  type ProjectInvite,
  type ProjectMember,
  type ProjectRole,
} from '../lib/collaboration'
import './ProjectCollaborationPanel.css'

type ProjectCollaborationPanelProps = {
  projectId: string
}

const ROLE_OPTIONS: ProjectRole[] = ['viewer', 'member', 'admin']

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function formatMemberLabel(member: ProjectMember) {
  if (member.email?.trim()) {
    return member.email
  }
  return 'Unknown member'
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

export function ProjectCollaborationPanel({ projectId }: ProjectCollaborationPanelProps) {
  const { user } = useAuth()
  const toast = useToast()
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [invites, setInvites] = useState<ProjectInvite[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<ProjectRole>('member')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const selectedProject = projectId && projectId !== 'all'

  const currentUserRole = useMemo(() => {
    if (!selectedProject || !user?.id) {
      return null
    }
    return members.find((member) => member.user_id === user.id)?.role ?? null
  }, [members, selectedProject, user?.id])

  const canManageMembers = currentUserRole === 'owner' || currentUserRole === 'admin'

  const loadData = async () => {
    if (!selectedProject) {
      setMembers([])
      setInvites([])
      return
    }

    setLoading(true)
    try {
      const [nextMembers, nextInvites] = await Promise.all([
        fetchProjectMembers(projectId),
        fetchProjectInvites(projectId),
      ])
      setMembers(nextMembers)
      setInvites(nextInvites)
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
  }, [projectId, selectedProject])

  const sendInvite = async () => {
    if (!selectedProject) {
      toast.error('Select a project to send an invite.')
      return false
    }

    setSaving(true)
    try {
      const invite = await inviteProjectMember(projectId, inviteEmail, inviteRole)
      setInvites((previous) => [invite, ...previous])
      setInviteEmail('')
      setInviteRole('member')
      toast.success('Invite created successfully.')
      return true
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void sendInvite(),
        },
      })
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await sendInvite()
  }

  const handleRoleChange = async (member: ProjectMember, nextRole: ProjectRole) => {
    if (!selectedProject) {
      return
    }

    setSaving(true)
    try {
      const updated = await updateProjectMemberRole(projectId, member.user_id, nextRole)
      setMembers((previous) =>
        previous.map((item) => (item.id === member.id ? { ...item, ...updated } : item)),
      )
      toast.success('Member role updated.')
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleRoleChange(member, nextRole),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  const handleRemoveMember = async (member: ProjectMember) => {
    if (!selectedProject) {
      return
    }

    const confirmed = window.confirm('Remove this member from the project?')
    if (!confirmed) {
      return
    }

    setSaving(true)
    try {
      await removeProjectMember(projectId, member.user_id)
      setMembers((previous) => previous.filter((item) => item.id !== member.id))
      toast.success('Member removed.')
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void handleRemoveMember(member),
        },
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="collab-card" aria-label="Project collaboration">
      <h2>Team Collaboration</h2>

      {!selectedProject ? (
        <p className="task-empty">Select a project above to manage members and invites.</p>
      ) : null}

      <form className="collab-invite-form" onSubmit={handleInvite}>
        <label>
          Invite by email
          <input
            type="email"
            value={inviteEmail}
            onChange={(event) => setInviteEmail(event.target.value)}
            placeholder="teammate@company.com"
            disabled={!selectedProject || !canManageMembers || saving}
            required
          />
        </label>

        <label>
          Role
          <select
            value={inviteRole}
            onChange={(event) => setInviteRole(event.target.value as ProjectRole)}
            disabled={!selectedProject || !canManageMembers || saving}
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </label>

        <button type="submit" disabled={!selectedProject || !canManageMembers || saving}>
          {saving ? 'Saving...' : 'Send invite'}
        </button>
      </form>
      <p className="field-hint">
        Invitees will receive in-app invites. Direct Gmail delivery requires a configured email provider.
      </p>

      {!selectedProject ? null : (
        <>
          <div className="collab-grid">
            <article className="collab-section">
              <h3>Members</h3>
              {members.length === 0 ? <p className="task-empty">No members yet.</p> : null}
              <ul className="collab-list">
                {members.map((member) => {
                  const disableRoleChange = !canManageMembers || member.role === 'owner' || saving
                  const disableRemove = !canManageMembers || member.role === 'owner' || saving

                  return (
                    <li key={member.id} className="collab-item">
                      <div>
                        <strong>{formatMemberLabel(member)}</strong>
                        <p>Added: {formatDate(member.created_at)}</p>
                      </div>
                      <div className="collab-actions">
                        <select
                          value={member.role}
                          onChange={(event) =>
                            void handleRoleChange(member, event.target.value as ProjectRole)
                          }
                          disabled={disableRoleChange}
                          aria-label={`Change role for member ${formatMemberLabel(member)}`}
                        >
                          {(['owner', ...ROLE_OPTIONS] as ProjectRole[]).map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void handleRemoveMember(member)}
                          disabled={disableRemove}
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </article>

            <article className="collab-section">
              <h3>Pending Invites</h3>
              {invites.length === 0 ? <p className="task-empty">No pending invites.</p> : null}
              <ul className="collab-list">
                {invites.map((invite) => (
                  <li key={invite.id} className="collab-item">
                    <div>
                      <strong>{invite.email}</strong>
                      <p>Role: {invite.role}</p>
                      <p>Expires: {formatDate(invite.expires_at)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </>
      )}

      {loading ? <p className="status-message compact" role="status">Loading collaboration data...</p> : null}
      {selectedProject && !canManageMembers ? (
        <p className="field-hint">
          Your role is <strong>{currentUserRole ?? 'unknown'}</strong>. Permissions: owner/admin can
          edit or delete any task, member can edit or delete only their own tasks, viewer is read-only.
        </p>
      ) : null}
    </section>
  )
}
