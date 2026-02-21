import type { Task } from './tasks'

type CalendarTask = Pick<Task, 'id' | 'title' | 'description' | 'deadline'>

function toUtcCalendarTimestamp(value: Date) {
  return value.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function escapeIcsText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function sanitizeFileName(value: string) {
  const trimmed = value.trim() || 'task-deadline'
  return trimmed.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
}

function resolveEventWindow(deadline: string | null) {
  const endAt = deadline ? new Date(deadline) : new Date(Date.now() + 60 * 60 * 1000)
  if (Number.isNaN(endAt.getTime())) {
    throw new Error('Task deadline is invalid.')
  }

  const startAt = new Date(endAt.getTime() - 30 * 60 * 1000)
  return { startAt, endAt }
}

function encodeGoogleCalendarDate(value: Date) {
  return toUtcCalendarTimestamp(value)
}

export function buildGoogleCalendarUrl(task: CalendarTask) {
  const { startAt, endAt } = resolveEventWindow(task.deadline)
  const detailsLines = [task.description?.trim() ?? '', `Task ID: ${task.id}`].filter(Boolean)
  const details = detailsLines.join('\n')

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: task.title.trim() || 'Task deadline',
    details,
    dates: `${encodeGoogleCalendarDate(startAt)}/${encodeGoogleCalendarDate(endAt)}`,
  })

  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export function createTaskIcs(task: CalendarTask) {
  const { startAt, endAt } = resolveEventWindow(task.deadline)
  const now = toUtcCalendarTimestamp(new Date())
  const summary = escapeIcsText(task.title.trim() || 'Task deadline')
  const description = escapeIcsText(
    [task.description?.trim() ?? '', `Task ID: ${task.id}`].filter(Boolean).join('\n'),
  )

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Task Management System//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${task.id}@task-management-system.local`,
    `DTSTAMP:${now}`,
    `DTSTART:${toUtcCalendarTimestamp(startAt)}`,
    `DTEND:${toUtcCalendarTimestamp(endAt)}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}

export function downloadTaskIcsFile(task: CalendarTask) {
  const icsText = createTaskIcs(task)
  const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${sanitizeFileName(task.title)}.ics`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}
