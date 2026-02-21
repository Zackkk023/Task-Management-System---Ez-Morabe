import { supabase } from './supabaseClient'

type ReportRpcRow = Record<string, unknown>

export type ProjectProgressReport = {
  project_id: string
  project_name: string
  total_tasks: number
  completed_tasks: number
  pending_tasks: number
  in_progress_tasks: number
  overdue_tasks: number
  completion_rate: number
}

export type MemberPerformanceReport = {
  project_id: string
  user_id: string
  email: string | null
  total_tasks: number
  completed_tasks: number
  pending_tasks: number
  in_progress_tasks: number
  overdue_tasks: number
  completion_rate: number
}

function toNumber(value: unknown) {
  const asNumber = Number(value ?? 0)
  return Number.isFinite(asNumber) ? asNumber : 0
}

function normalizeProjectProgressRow(row: ReportRpcRow): ProjectProgressReport {
  return {
    project_id: String(row.project_id ?? ''),
    project_name: String(row.project_name ?? 'Untitled project'),
    total_tasks: toNumber(row.total_tasks),
    completed_tasks: toNumber(row.completed_tasks),
    pending_tasks: toNumber(row.pending_tasks),
    in_progress_tasks: toNumber(row.in_progress_tasks),
    overdue_tasks: toNumber(row.overdue_tasks),
    completion_rate: toNumber(row.completion_rate),
  }
}

function normalizeMemberPerformanceRow(row: ReportRpcRow): MemberPerformanceReport {
  return {
    project_id: String(row.project_id ?? ''),
    user_id: String(row.user_id ?? ''),
    email: row.email ? String(row.email) : null,
    total_tasks: toNumber(row.total_tasks),
    completed_tasks: toNumber(row.completed_tasks),
    pending_tasks: toNumber(row.pending_tasks),
    in_progress_tasks: toNumber(row.in_progress_tasks),
    overdue_tasks: toNumber(row.overdue_tasks),
    completion_rate: toNumber(row.completion_rate),
  }
}

function rpcProjectId(selectedProjectId?: string) {
  if (!selectedProjectId || selectedProjectId === 'all') {
    return null
  }
  return selectedProjectId
}

export async function fetchProjectProgressReport(selectedProjectId?: string) {
  const { data, error } = await supabase.rpc('report_project_progress', {
    p_project_id: rpcProjectId(selectedProjectId),
  })

  if (error) {
    throw new Error(error.message)
  }

  return ((data ?? []) as ReportRpcRow[]).map(normalizeProjectProgressRow)
}

export async function fetchMemberPerformanceReport(selectedProjectId?: string) {
  const { data, error } = await supabase.rpc('report_member_performance', {
    p_project_id: rpcProjectId(selectedProjectId),
  })

  if (error) {
    throw new Error(error.message)
  }

  return ((data ?? []) as ReportRpcRow[]).map(normalizeMemberPerformanceRow)
}
