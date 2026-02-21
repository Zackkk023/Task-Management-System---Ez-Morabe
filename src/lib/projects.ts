import { supabase } from './supabaseClient'

export type Project = {
  id: string
  user_id: string
  name: string
  description: string | null
  created_at: string
  updated_at: string
}
export type CreateProjectInput = {
  name: string
  description?: string | null
}

async function requireUserId() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error) {
    throw new Error(error.message)
  }

  if (!user) {
    throw new Error('You must be logged in to perform this action.')
  }

  return user.id
}

export async function fetchProjectsForCurrentUser() {
  await requireUserId()

  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as Project[]
}

export async function createProject(input: CreateProjectInput) {
  const userId = await requireUserId()
  const name = input.name.trim()

  if (!name) {
    throw new Error('Project name is required.')
  }

  const payload = {
    user_id: userId,
    name,
    description: input.description?.trim() || null,
  }

  const { data, error } = await supabase.from('projects').insert(payload).select('*').single()

  if (error) {
    throw new Error(error.message)
  }

  return data as Project
}
