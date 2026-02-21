import { useEffect, useMemo, useState } from 'react'
import {
  fetchMemberPerformanceReport,
  fetchProjectProgressReport,
  type MemberPerformanceReport,
  type ProjectProgressReport,
} from '../lib/reporting'
import './ReportingDashboard.css'

type ReportingDashboardProps = {
  selectedProjectId?: string
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

function memberLabel(member: MemberPerformanceReport) {
  if (member.email?.trim()) {
    return member.email
  }
  return 'Unknown member'
}

export function ReportingDashboard({ selectedProjectId = 'all' }: ReportingDashboardProps) {
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [projectProgress, setProjectProgress] = useState<ProjectProgressReport[]>([])
  const [memberPerformance, setMemberPerformance] = useState<MemberPerformanceReport[]>([])

  const loadReports = async () => {
    setLoading(true)
    setErrorMessage('')
    try {
      const [progressData, memberData] = await Promise.all([
        fetchProjectProgressReport(selectedProjectId),
        fetchMemberPerformanceReport(selectedProjectId),
      ])
      setProjectProgress(progressData)
      setMemberPerformance(memberData)
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadReports()
  }, [selectedProjectId])

  const totals = useMemo(() => {
    return projectProgress.reduce(
      (accumulator, item) => {
        accumulator.totalTasks += item.total_tasks
        accumulator.completedTasks += item.completed_tasks
        accumulator.pendingTasks += item.pending_tasks
        accumulator.inProgressTasks += item.in_progress_tasks
        accumulator.overdueTasks += item.overdue_tasks
        return accumulator
      },
      {
        totalTasks: 0,
        completedTasks: 0,
        pendingTasks: 0,
        inProgressTasks: 0,
        overdueTasks: 0,
      },
    )
  }, [projectProgress])

  const completionRate = useMemo(() => {
    if (!totals.totalTasks) {
      return 0
    }
    return Math.round((totals.completedTasks / totals.totalTasks) * 10000) / 100
  }, [totals.completedTasks, totals.totalTasks])

  return (
    <section className="reporting-card" aria-label="Reporting and analytics">
      <header className="reporting-header">
        <div>
          <h3>Reporting & Analytics</h3>
          <p>Completion rates, overdue tasks, and team performance.</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void loadReports()}>
          Refresh reports
        </button>
      </header>

      {loading ? <p className="status-message compact">Loading analytics...</p> : null}
      {errorMessage ? <p className="error-message">{errorMessage}</p> : null}

      {!loading && !errorMessage ? (
        <>
          <div className="reporting-kpis">
            <article className="kpi-item">
              <h4>Total tasks</h4>
              <p>{totals.totalTasks}</p>
            </article>
            <article className="kpi-item">
              <h4>Completed</h4>
              <p>{totals.completedTasks}</p>
            </article>
            <article className="kpi-item">
              <h4>Overdue</h4>
              <p>{totals.overdueTasks}</p>
            </article>
            <article className="kpi-item">
              <h4>Completion rate</h4>
              <p>{completionRate.toFixed(2)}%</p>
            </article>
          </div>

          <div className="reporting-grid">
            <article className="reporting-section">
              <h4>Project Progress</h4>
              <ul className="reporting-list">
                {projectProgress.map((project) => (
                  <li key={project.project_id} className="reporting-item">
                    <div className="reporting-item-head">
                      <strong>{project.project_name}</strong>
                      <span>{project.completion_rate.toFixed(2)}%</span>
                    </div>
                    <div className="progress-track" aria-hidden="true">
                      <span
                        className="progress-fill"
                        style={{ width: `${Math.max(0, Math.min(project.completion_rate, 100))}%` }}
                      />
                    </div>
                    <p>
                      {project.completed_tasks}/{project.total_tasks} completed, {project.overdue_tasks} overdue
                    </p>
                  </li>
                ))}
                {projectProgress.length === 0 ? <li className="task-empty">No projects to report.</li> : null}
              </ul>
            </article>

            <article className="reporting-section">
              <h4>Member Performance</h4>
              <ul className="reporting-list">
                {memberPerformance.map((member) => (
                  <li
                    key={`${member.project_id}-${member.user_id}`}
                    className="reporting-item"
                  >
                    <div className="reporting-item-head">
                      <strong>{memberLabel(member)}</strong>
                      <span>{member.completion_rate.toFixed(2)}%</span>
                    </div>
                    <p>
                      {member.completed_tasks}/{member.total_tasks} completed, {member.overdue_tasks} overdue
                    </p>
                  </li>
                ))}
                {memberPerformance.length === 0 ? (
                  <li className="task-empty">No member activity in this scope.</li>
                ) : null}
              </ul>
            </article>
          </div>
        </>
      ) : null}
    </section>
  )
}
