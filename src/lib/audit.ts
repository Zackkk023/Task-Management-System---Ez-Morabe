import { jsPDF } from 'jspdf'
import { supabase } from './supabaseClient'

export type AuditLogEntry = {
  id: number
  task_id: string
  task_title: string
  project_id: string
  actor_email: string | null
  action: string
  created_at: string
  meta: Record<string, unknown>
}

function toUnknownRecord(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  return value as Record<string, unknown>
}

function sanitizeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export async function fetchAuditLogEntries(selectedProjectId = 'all', limit = 500) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : 500

  const { data: activityRows, error: activityError } = await supabase
    .from('task_activity')
    .select('id, task_id, actor_email, action, created_at, meta')
    .order('created_at', { ascending: false })
    .limit(safeLimit)

  if (activityError) {
    throw new Error(activityError.message)
  }

  const taskIds = Array.from(new Set((activityRows ?? []).map((row) => row.task_id).filter(Boolean)))
  if (!taskIds.length) {
    return []
  }

  const { data: taskRows, error: taskError } = await supabase
    .from('tasks')
    .select('id, project_id, title')
    .in('id', taskIds)

  if (taskError) {
    throw new Error(taskError.message)
  }

  const taskById = new Map(
    (taskRows ?? []).map((task) => [
      String(task.id),
      {
        title: String(task.title ?? 'Untitled task'),
        project_id: String(task.project_id ?? ''),
      },
    ]),
  )

  const entries = (activityRows ?? [])
    .map((row) => {
      const taskInfo = taskById.get(String(row.task_id))
      if (!taskInfo) {
        return null
      }
      return {
        id: Number(row.id),
        task_id: String(row.task_id),
        task_title: taskInfo.title,
        project_id: taskInfo.project_id,
        actor_email: row.actor_email ? String(row.actor_email) : null,
        action: String(row.action),
        created_at: String(row.created_at),
        meta: toUnknownRecord(row.meta),
      } satisfies AuditLogEntry
    })
    .filter((entry): entry is AuditLogEntry => Boolean(entry))

  if (selectedProjectId && selectedProjectId !== 'all') {
    return entries.filter((entry) => entry.project_id === selectedProjectId)
  }

  return entries
}

function escapeCsv(value: unknown) {
  const text = String(value ?? '')
  if (/[,"\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

export function exportAuditLogCsv(entries: AuditLogEntry[], fileLabel = 'audit-log') {
  const header = ['created_at', 'project_id', 'task_id', 'task_title', 'actor_email', 'action', 'meta']
  const rows = entries.map((entry) => [
    entry.created_at,
    entry.project_id,
    entry.task_id,
    entry.task_title,
    entry.actor_email ?? '',
    entry.action,
    JSON.stringify(entry.meta),
  ])

  const csv = [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  downloadBlob(blob, `${sanitizeFileName(fileLabel)}.csv`)
}

export function exportAuditLogPdf(entries: AuditLogEntry[], fileLabel = 'audit-log') {
  const doc = new jsPDF({
    unit: 'pt',
    format: 'a4',
  })
  const marginX = 32
  let y = 42

  doc.setFontSize(16)
  doc.text('Audit Log Export', marginX, y)
  y += 22

  doc.setFontSize(10)
  doc.text(`Generated: ${new Date().toLocaleString()}`, marginX, y)
  y += 16
  doc.text(`Rows: ${entries.length}`, marginX, y)
  y += 18

  for (const entry of entries) {
    if (y > 770) {
      doc.addPage()
      y = 42
    }

    const line = `${new Date(entry.created_at).toLocaleString()} | ${entry.task_title} | ${
      entry.actor_email ?? 'Unknown'
    } | ${entry.action}`
    const wrapped = doc.splitTextToSize(line, 530)
    doc.text(wrapped, marginX, y)
    y += wrapped.length * 12 + 8
  }

  doc.save(`${sanitizeFileName(fileLabel)}.pdf`)
}
