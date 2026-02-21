import { useEffect, useState } from 'react'
import { useToast } from '../context/ToastContext'
import {
  exportAuditLogCsv,
  exportAuditLogPdf,
  fetchAuditLogEntries,
  type AuditLogEntry,
} from '../lib/audit'
import './AuditExportPanel.css'

type AuditExportPanelProps = {
  selectedProjectId?: string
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

export function AuditExportPanel({ selectedProjectId = 'all' }: AuditExportPanelProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [entries, setEntries] = useState<AuditLogEntry[]>([])

  const loadEntries = async () => {
    setLoading(true)
    try {
      const next = await fetchAuditLogEntries(selectedProjectId)
      setEntries(next)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadEntries(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadEntries()
  }, [selectedProjectId])

  const handleExportCsv = () => {
    exportAuditLogCsv(entries, `audit-log-${selectedProjectId}`)
    toast.success('Audit log CSV exported.')
  }

  const handleExportPdf = () => {
    exportAuditLogPdf(entries, `audit-log-${selectedProjectId}`)
    toast.success('Audit log PDF exported.')
  }

  return (
    <section className="audit-card" aria-label="Audit trail export">
      <header className="audit-header">
        <div>
          <h3>Audit Trail</h3>
          <p>Export filtered activity logs for compliance and reporting.</p>
        </div>
        <div className="audit-actions">
          <button type="button" className="secondary-button" onClick={() => void loadEntries()}>
            Refresh
          </button>
          <button type="button" onClick={handleExportCsv} disabled={!entries.length || loading}>
            Export CSV
          </button>
          <button type="button" onClick={handleExportPdf} disabled={!entries.length || loading}>
            Export PDF
          </button>
        </div>
      </header>

      {loading ? <p className="status-message compact">Loading audit logs...</p> : null}
      {!loading && entries.length === 0 ? (
        <p className="task-empty">No audit logs in the selected scope.</p>
      ) : null}

      {!loading && entries.length > 0 ? (
        <ul className="audit-list">
          {entries.slice(0, 30).map((entry) => (
            <li key={entry.id} className="audit-item">
              <div className="audit-row">
                <strong>{entry.task_title}</strong>
                <span>{formatDate(entry.created_at)}</span>
              </div>
              <p>
                Actor: {entry.actor_email ?? 'Unknown'} | Action: {entry.action}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
