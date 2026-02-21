import { supabase } from './supabaseClient'

export type ProjectRole = 'owner' | 'admin' | 'member' | 'viewer'

export type ProjectMember = {
  id: string
  project_id: string
  user_id: string
  role: ProjectRole
  invited_by: string | null
  created_at: string
  email?: string | null
}

export type ProjectInvite = {
  id: string
  project_id: string
  project_name?: string
  email: string
  role: ProjectRole
  token: string
  invited_by: string
  accepted_at: string | null
  expires_at: string
  created_at: string
}

function assertProject(projectId: string) {
  if (!projectId || projectId === 'all') {
    throw new Error('Select a project first.')
  }
}

function assertEmail(email: string) {
  const normalized = email.trim().toLowerCase()
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  if (!emailRegex.test(normalized)) {
    throw new Error('Provide a valid email address.')
  }

  return normalized
}

export async function fetchProjectMembers(projectId: string) {
  assertProject(projectId)

  const { data, error } = await supabase.rpc('list_project_members', {
    p_project_id: projectId,
  })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as ProjectMember[]
}

export async function fetchProjectInvites(projectId: string) {
  assertProject(projectId)

  const { data, error } = await supabase
    .from('project_invites')
    .select('*')
    .eq('project_id', projectId)
    .is('accepted_at', null)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as ProjectInvite[]
}

export async function inviteProjectMember(projectId: string, email: string, role: ProjectRole) {
  assertProject(projectId)
  const normalizedEmail = assertEmail(email)

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError) {
    throw new Error(userError.message)
  }

  if (!user) {
    throw new Error('You must be logged in.')
  }

  const payload = {
    project_id: projectId,
    email: normalizedEmail,
    role,
    invited_by: user.id,
    token: crypto.randomUUID(),
  }

  const { data, error } = await supabase
    .from('project_invites')
    .insert(payload)
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as ProjectInvite
}

export async function fetchMyProjectInvites() {
  const { data, error } = await supabase.rpc('list_my_project_invites')
  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as ProjectInvite[]
}

export async function acceptProjectInvite(token: string) {
  const normalizedToken = token.trim()
  if (!normalizedToken) {
    throw new Error('Invite token is required.')
  }

  const { data, error } = await supabase.rpc('accept_project_invite', {
    p_token: normalizedToken,
  })

  if (error) {
    throw new Error(error.message)
  }

  return data as ProjectInvite
}

export async function updateProjectMemberRole(
  projectId: string,
  userId: string,
  role: ProjectRole,
) {
  assertProject(projectId)

  const { data, error } = await supabase
    .from('project_members')
    .update({ role })
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data as ProjectMember
}

export async function removeProjectMember(projectId: string, userId: string) {
  assertProject(projectId)

  const { error } = await supabase
    .from('project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', userId)

  if (error) {
    throw new Error(error.message)
  }
}
