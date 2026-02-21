-- Phase 5 fix: expose member email addresses for project members
-- Run after prior phase migrations.

create or replace function public.list_project_members(p_project_id uuid)
returns table (
  id uuid,
  project_id uuid,
  user_id uuid,
  role public.project_role,
  invited_by uuid,
  created_at timestamptz,
  email text
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if p_project_id is null then
    raise exception 'Project id is required.';
  end if;

  if not public.is_project_member(p_project_id) then
    raise exception 'Not authorized to view project members.';
  end if;

  return query
  select
    pm.id,
    pm.project_id,
    pm.user_id,
    pm.role,
    pm.invited_by,
    pm.created_at,
    u.email::text as email
  from public.project_members pm
  left join auth.users u
    on u.id = pm.user_id
  where pm.project_id = p_project_id
  order by pm.created_at asc;
end;
$$;

grant execute on function public.list_project_members(uuid) to authenticated;
