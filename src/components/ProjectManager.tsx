import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useToast } from '../context/ToastContext'
import { createProject, fetchProjectsForCurrentUser, type Project } from '../lib/projects'
import './ProjectManager.css'

type ProjectManagerProps = {
  selectedProjectId: string
  onSelectProject: (projectId: string) => void
  refreshKey?: number
  onProjectCreated?: () => void
  onProjectsChange?: (projects: Project[]) => void
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }
  return 'Unexpected error.'
}

export function ProjectManager({
  selectedProjectId,
  onSelectProject,
  refreshKey = 0,
  onProjectCreated,
  onProjectsChange,
}: ProjectManagerProps) {
  const toast = useToast()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  const hasProjects = useMemo(() => projects.length > 0, [projects.length])

  const loadProjects = async () => {
    setLoading(true)
    try {
      const fetched = await fetchProjectsForCurrentUser()
      setProjects(fetched)
      onProjectsChange?.(fetched)
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void loadProjects(),
        },
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadProjects()
  }, [refreshKey])

  useEffect(() => {
    if (selectedProjectId === 'all') {
      return
    }

    const stillExists = projects.some((project) => project.id === selectedProjectId)
    if (!stillExists && projects.length > 0) {
      onSelectProject('all')
    }
  }, [onSelectProject, projects, selectedProjectId])

  const submitProject = async () => {
    if (!name.trim()) {
      toast.error('Project name is required.')
      return false
    }

    setCreating(true)
    try {
      const created = await createProject({
        name,
        description,
      })

      const nextProjects = [created, ...projects]
      setProjects(nextProjects)
      onProjectsChange?.(nextProjects)
      setName('')
      setDescription('')
      toast.success('Project created successfully.')
      onProjectCreated?.()
      return true
    } catch (error) {
      const message = getErrorMessage(error)
      toast.error(message, {
        retry: {
          label: 'Retry',
          onClick: () => void submitProject(),
        },
      })
      return false
    } finally {
      setCreating(false)
    }
  }

  const handleCreateProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await submitProject()
  }

  return (
    <section className="project-card" aria-label="Projects manager">
      <h2>Projects</h2>

      <form onSubmit={handleCreateProject} className="project-form" aria-describedby="project-form-help">
        <p id="project-form-help" className="field-hint">
          Add a project first, then assign tasks to it.
        </p>
        <label>
          Project name
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Marketing Website"
            title="Enter a short and clear project name"
            maxLength={100}
            required
          />
        </label>

        <label>
          Description
          <input
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional"
            title="Optional project description"
            maxLength={200}
          />
        </label>

        <button type="submit" disabled={creating} aria-busy={creating}>
          {creating ? 'Creating project...' : 'Create project'}
        </button>
      </form>

      <div className="project-filter-row">
        <label>
          Filter tasks by project
          <select
            value={selectedProjectId}
            onChange={(event) => onSelectProject(event.target.value)}
            title="Choose a project to filter tasks"
            aria-label="Filter tasks by project"
          >
            <option value="all">All projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="secondary-button"
          onClick={() => void loadProjects()}
          disabled={loading}
          aria-label="Reload project list"
          title="Reload project list"
        >
          Refresh projects
        </button>
      </div>

      {loading ? <p className="status-message compact" role="status">Loading projects...</p> : null}
      {!loading && !hasProjects ? <p className="task-empty">No projects yet.</p> : null}

      {hasProjects ? (
        <ul className="project-list" role="list" aria-label="Project list">
          {projects.map((project) => (
            <li
              key={project.id}
              className={`project-item ${selectedProjectId === project.id ? 'selected' : ''}`}
              title={project.description ?? project.name}
            >
              <div>
                <strong>{project.name}</strong>
                {project.description ? <p>{project.description}</p> : null}
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onSelectProject(project.id)}
                aria-label={`Select project ${project.name}`}
              >
                {selectedProjectId === project.id ? 'Selected' : 'Select'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
