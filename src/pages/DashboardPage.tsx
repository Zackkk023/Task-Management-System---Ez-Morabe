import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { NotificationCenter } from '../components/NotificationCenter'
import { fetchProjectsForCurrentUser, type Project } from '../lib/projects'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import './DashboardPage.css'

const AddTaskForm = lazy(async () => {
  const module = await import('../components/AddTaskForm')
  return { default: module.AddTaskForm }
})
const TaskList = lazy(async () => {
  const module = await import('../components/TaskList')
  return { default: module.TaskList }
})
const MyProjectInvitesPanel = lazy(async () => {
  const module = await import('../components/MyProjectInvitesPanel')
  return { default: module.MyProjectInvitesPanel }
})
const ProjectManager = lazy(async () => {
  const module = await import('../components/ProjectManager')
  return { default: module.ProjectManager }
})
const ProjectCollaborationPanel = lazy(async () => {
  const module = await import('../components/ProjectCollaborationPanel')
  return { default: module.ProjectCollaborationPanel }
})
const ReportingDashboard = lazy(async () => {
  const module = await import('../components/ReportingDashboard')
  return { default: module.ReportingDashboard }
})
const NotificationPreferences = lazy(async () => {
  const module = await import('../components/NotificationPreferences')
  return { default: module.NotificationPreferences }
})
const ReliabilityDashboard = lazy(async () => {
  const module = await import('../components/ReliabilityDashboard')
  return { default: module.ReliabilityDashboard }
})
const SecurityCenter = lazy(async () => {
  const module = await import('../components/SecurityCenter')
  return { default: module.SecurityCenter }
})
const AuditExportPanel = lazy(async () => {
  const module = await import('../components/AuditExportPanel')
  return { default: module.AuditExportPanel }
})

type DashboardView = 'tasks' | 'projects' | 'reports' | 'settings'

const NAV_ITEMS: Array<{ id: DashboardView; label: string; hint: string }> = [
  { id: 'tasks', label: 'Tasks', hint: 'Plan, prioritize, and track progress' },
  { id: 'projects', label: 'Projects', hint: 'Create and organize workspaces' },
  { id: 'reports', label: 'Reports', hint: 'Completion, overdue, and team metrics' },
  { id: 'settings', label: 'Settings', hint: 'Accessibility and account controls' },
]

export function DashboardPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [taskRefreshKey, setTaskRefreshKey] = useState(0)
  const [projectRefreshKey, setProjectRefreshKey] = useState(0)
  const [selectedProjectId, setSelectedProjectId] = useState('all')
  const [activeView, setActiveView] = useState<DashboardView>('tasks')
  const [projects, setProjects] = useState<Project[]>([])

  useEffect(() => {
    const loadProjects = async () => {
      try {
        const fetched = await fetchProjectsForCurrentUser()
        setProjects(fetched)
      } catch {
        setProjects([])
      }
    }

    void loadProjects()
  }, [projectRefreshKey])

  useEffect(() => {
    const handleInviteAccepted = () => {
      setProjectRefreshKey((value) => value + 1)
      setTaskRefreshKey((value) => value + 1)
    }

    window.addEventListener('project-invite-accepted', handleInviteAccepted)
    return () => {
      window.removeEventListener('project-invite-accepted', handleInviteAccepted)
    }
  }, [])

  const selectedProjectLabel = useMemo(() => {
    if (selectedProjectId === 'all') {
      return 'All projects'
    }
    return projects.find((project) => project.id === selectedProjectId)?.name ?? 'Selected project'
  }, [projects, selectedProjectId])

  const handleLogout = async () => {
    setLoading(true)
    const { error } = await supabase.auth.signOut()
    setLoading(false)

    if (error) {
      toast.error(error.message)
    }
  }

  return (
    <main className="dashboard-shell">
      <aside className="dashboard-nav" aria-label="Main navigation">
        <div className="brand-block">
          <p className="brand-kicker">Task Management System</p>
          <h1>Work Console</h1>
          <p className="brand-subtitle">Stay focused with project-first task execution.</p>
        </div>

        <div className="nav-tabs" role="tablist" aria-label="Dashboard sections">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={activeView === item.id}
              aria-controls={`panel-${item.id}`}
              className={`nav-tab ${activeView === item.id ? 'active' : ''}`}
              onClick={() => setActiveView(item.id)}
            >
              <span className="nav-tab-label">{item.label}</span>
              <span className="nav-tab-hint">{item.hint}</span>
            </button>
          ))}
        </div>
      </aside>

      <section className="dashboard-main">
        <header className="dashboard-topbar">
          <div>
            <p className="topbar-label">Logged in as</p>
            <p className="topbar-email">{user?.email}</p>
          </div>
          <div className="topbar-actions">
            <NotificationCenter />
            <button
              type="button"
              onClick={handleLogout}
              disabled={loading}
              aria-label="Logout from account"
              title="Logout"
            >
              {loading ? 'Logging out...' : 'Logout'}
            </button>
          </div>
        </header>

        <section
          id="panel-tasks"
          role="tabpanel"
          aria-labelledby="tab-tasks"
          hidden={activeView !== 'tasks'}
          className="dashboard-panel"
        >
          <div className="panel-heading">
            <div>
              <h2>Task Board</h2>
              <p>Current scope: {selectedProjectLabel}</p>
            </div>
            <label className="panel-filter">
              Project filter
              <select
                value={selectedProjectId}
                onChange={(event) => setSelectedProjectId(event.target.value)}
                aria-label="Filter tasks by project"
                title="Filter tasks by project"
              >
                <option value="all">All projects</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <Suspense fallback={<p className="status-message compact">Loading task tools...</p>}>
            <AddTaskForm
              onTaskCreated={() => setTaskRefreshKey((value) => value + 1)}
              projectRefreshKey={projectRefreshKey}
              defaultProjectId={selectedProjectId}
            />
            <TaskList
              refreshKey={taskRefreshKey}
              selectedProjectId={selectedProjectId}
              projectRefreshKey={projectRefreshKey}
            />
          </Suspense>
        </section>

        <section
          id="panel-projects"
          role="tabpanel"
          aria-labelledby="tab-projects"
          hidden={activeView !== 'projects'}
          className="dashboard-panel"
        >
          <Suspense fallback={<p className="status-message compact">Loading project tools...</p>}>
            <MyProjectInvitesPanel
              onInviteAccepted={() => {
                setProjectRefreshKey((value) => value + 1)
                setTaskRefreshKey((value) => value + 1)
              }}
            />
            <ProjectManager
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              refreshKey={projectRefreshKey}
              onProjectsChange={setProjects}
              onProjectCreated={() => {
                setProjectRefreshKey((value) => value + 1)
                setTaskRefreshKey((value) => value + 1)
              }}
            />
            <ProjectCollaborationPanel projectId={selectedProjectId} />
          </Suspense>
        </section>

        <section
          id="panel-reports"
          role="tabpanel"
          aria-labelledby="tab-reports"
          hidden={activeView !== 'reports'}
          className="dashboard-panel"
        >
          <div className="panel-heading">
            <div>
              <h2>Reports</h2>
              <p>Current scope: {selectedProjectLabel}</p>
            </div>
            <label className="panel-filter">
              Project filter
              <select
                value={selectedProjectId}
                onChange={(event) => setSelectedProjectId(event.target.value)}
                aria-label="Filter reports by project"
                title="Filter reports by project"
              >
                <option value="all">All projects</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Suspense fallback={<p className="status-message compact">Loading reports...</p>}>
            <ReportingDashboard selectedProjectId={selectedProjectId} />
          </Suspense>
        </section>

        <section
          id="panel-settings"
          role="tabpanel"
          aria-labelledby="tab-settings"
          hidden={activeView !== 'settings'}
          className="dashboard-panel settings-panel"
        >
          <h2>Settings</h2>
          <Suspense fallback={<p className="status-message compact">Loading settings...</p>}>
            <NotificationPreferences />
            <ReliabilityDashboard />
            <SecurityCenter />
            <AuditExportPanel selectedProjectId={selectedProjectId} />
          </Suspense>
          <div className="settings-grid">
            <article className="settings-card">
              <h3>Keyboard & Accessibility</h3>
              <p>
                Use Tab to move through controls, Enter/Space to activate buttons, and drag handles
                for keyboard-enabled reordering in supported browsers.
              </p>
            </article>
            <article className="settings-card">
              <h3>Visual Theme</h3>
              <p>
                This interface uses high-contrast color tokens, clear status tags, and larger tap
                targets for mobile usage.
              </p>
            </article>
            <article className="settings-card">
              <h3>Productivity Tips</h3>
              <p>
                Keep one project selected when planning your day. Use search and manual sorting to
                quickly reprioritize work.
              </p>
            </article>
          </div>
        </section>
      </section>
    </main>
  )
}
