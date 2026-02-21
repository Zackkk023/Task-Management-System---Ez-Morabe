import { useEffect, useMemo, useState } from 'react'
import { fetchDeadlineReminderJobRuns, type DeadlineReminderJobRun } from '../lib/notifications'
import { clearRequestLogs, subscribeRequestLogs, type RequestLogEntry } from '../lib/observability'
import './ReliabilityDashboard.css'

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

export function ReliabilityDashboard() {
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [jobRuns, setJobRuns] = useState<DeadlineReminderJobRun[]>([])
  const [requestLogs, setRequestLogs] = useState<RequestLogEntry[]>([])

  const loadJobRuns = async () => {
    setLoading(true)
    setErrorMessage('')
    try {
      const runs = await fetchDeadlineReminderJobRuns(50)
      setJobRuns(runs)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadJobRuns()
  }, [])

  useEffect(() => {
    return subscribeRequestLogs((logs) => {
      setRequestLogs(logs.slice(0, 40))
    })
  }, [])

  const summary = useMemo(() => {
    const now = Date.now()
    const dayAgo = now - 24 * 60 * 60 * 1000

    const runsLast24h = jobRuns.filter((run) => new Date(run.created_at).getTime() >= dayAgo)
    const queuedLast24h = runsLast24h.reduce((total, run) => total + run.queued_count, 0)
    const lastRun = jobRuns[0] ?? null
    const errorRequests = requestLogs.filter((log) => !log.ok).length

    return {
      runsLast24h: runsLast24h.length,
      queuedLast24h,
      lastRunAt: lastRun?.created_at ?? null,
      errorRequests,
      totalRequests: requestLogs.length,
    }
  }, [jobRuns, requestLogs])

  return (
    <section className="reliability-card" aria-label="Operational reliability dashboard">
      <header className="reliability-header">
        <div>
          <h3>Reliability Dashboard</h3>
          <p>Reminder job health and client request telemetry.</p>
        </div>
        <div className="reliability-actions">
          <button type="button" className="secondary-button" onClick={() => void loadJobRuns()}>
            Refresh health
          </button>
          <button type="button" className="secondary-button" onClick={() => clearRequestLogs()}>
            Clear request logs
          </button>
        </div>
      </header>

      {loading ? <p className="status-message compact">Loading health metrics...</p> : null}
      {errorMessage ? <p className="error-message">{errorMessage}</p> : null}

      {!loading && !errorMessage ? (
        <>
          <div className="reliability-kpis">
            <article className="reliability-kpi">
              <h4>Runs (24h)</h4>
              <p>{summary.runsLast24h}</p>
            </article>
            <article className="reliability-kpi">
              <h4>Queued (24h)</h4>
              <p>{summary.queuedLast24h}</p>
            </article>
            <article className="reliability-kpi">
              <h4>Request Errors</h4>
              <p>{summary.errorRequests}</p>
            </article>
            <article className="reliability-kpi">
              <h4>Last Reminder Run</h4>
              <p>{summary.lastRunAt ? formatDate(summary.lastRunAt) : 'Never'}</p>
            </article>
          </div>

          <div className="reliability-grid">
            <article className="reliability-section">
              <h4>Recent Reminder Jobs</h4>
              <ul className="reliability-list">
                {jobRuns.map((run) => (
                  <li key={run.id} className="reliability-item">
                    <strong>{run.queued_count} queued</strong>
                    <span>Window: {run.window_hours ?? 'default'}h</span>
                    <span>{formatDate(run.created_at)}</span>
                  </li>
                ))}
                {jobRuns.length === 0 ? <li className="task-empty">No reminder runs yet.</li> : null}
              </ul>
            </article>

            <article className="reliability-section">
              <h4>Request Log ({summary.totalRequests})</h4>
              <ul className="reliability-list">
                {requestLogs.map((log) => (
                  <li key={log.id} className={`reliability-item ${log.ok ? 'ok' : 'error'}`}>
                    <strong>
                      {log.method} {log.status ?? 'ERR'} ({log.durationMs}ms)
                    </strong>
                    <span>{log.url}</span>
                    <span>{formatDate(log.timestamp)}</span>
                  </li>
                ))}
                {requestLogs.length === 0 ? <li className="task-empty">No requests recorded yet.</li> : null}
              </ul>
            </article>
          </div>
        </>
      ) : null}
    </section>
  )
}
