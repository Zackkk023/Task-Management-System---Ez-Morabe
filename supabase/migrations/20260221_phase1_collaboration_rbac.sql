-- Phase 1: Collaboration + RBAC Foundation
-- Run in Supabase SQL editor (or via Supabase migrations)

create extension if not exists pgcrypto;

do $$
begin
  create type public.project_role as enum ('owner', 'admin', 'member', 'viewer');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.project_role not null default 'member',
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create table if not exists public.project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null,
  role public.project_role not null default 'member',
  token text not null unique,
  invited_by uuid not null references auth.users(id),
  accepted_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create index if not exists project_members_project_idx on public.project_members(project_id);
create index if not exists project_members_user_idx on public.project_members(user_id);
create index if not exists project_invites_project_idx on public.project_invites(project_id);
create index if not exists project_invites_email_idx on public.project_invites(lower(email));

create or replace function public.add_project_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.project_members (project_id, user_id, role, invited_by)
  values (new.id, new.user_id, 'owner', new.user_id)
  on conflict (project_id, user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_add_project_owner_membership on public.projects;
create trigger trg_add_project_owner_membership
after insert on public.projects
for each row execute function public.add_project_owner_membership();

-- Backfill memberships for existing projects
insert into public.project_members (project_id, user_id, role, invited_by)
select p.id, p.user_id, 'owner'::public.project_role, p.user_id
from public.projects p
on conflict (project_id, user_id) do nothing;

create or replace function public.get_project_role(p_project_id uuid)
returns public.project_role
language sql
stable
security definer
set search_path = public
as $$
  select pm.role
  from public.project_members pm
  where pm.project_id = p_project_id
    and pm.user_id = auth.uid()
  limit 1
$$;

create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid()
  )
$$;

create or replace function public.is_project_manager(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid()
      and pm.role in ('owner', 'admin')
  )
$$;

alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;

-- Replace initial owner-only policies with RBAC-based policies
drop policy if exists "projects_select_own" on public.projects;
drop policy if exists "projects_insert_own" on public.projects;
drop policy if exists "projects_update_own" on public.projects;
drop policy if exists "projects_delete_own" on public.projects;

drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_delete_own" on public.tasks;

drop policy if exists "projects_select_member" on public.projects;
create policy "projects_select_member"
on public.projects for select
using (public.is_project_member(id) or user_id = auth.uid());

drop policy if exists "projects_insert_owner" on public.projects;
create policy "projects_insert_owner"
on public.projects for insert
with check (auth.uid() = user_id);

drop policy if exists "projects_update_manager" on public.projects;
create policy "projects_update_manager"
on public.projects for update
using (public.is_project_manager(id) or user_id = auth.uid())
with check (public.is_project_manager(id) or user_id = auth.uid());

drop policy if exists "projects_delete_owner" on public.projects;
create policy "projects_delete_owner"
on public.projects for delete
using (coalesce(public.get_project_role(id), 'viewer') = 'owner');

drop policy if exists "tasks_select_member" on public.tasks;
create policy "tasks_select_member"
on public.tasks for select
using (public.is_project_member(project_id));

drop policy if exists "tasks_insert_collaborator" on public.tasks;
create policy "tasks_insert_collaborator"
on public.tasks for insert
with check (
  public.is_project_member(project_id)
  and auth.uid() = user_id
  and coalesce(public.get_project_role(project_id), 'viewer') in ('owner', 'admin', 'member')
);

drop policy if exists "tasks_update_member_or_manager" on public.tasks;
create policy "tasks_update_member_or_manager"
on public.tasks for update
using (
  public.is_project_member(project_id)
  and (
    auth.uid() = user_id
    or public.is_project_manager(project_id)
  )
)
with check (
  public.is_project_member(project_id)
  and (
    auth.uid() = user_id
    or public.is_project_manager(project_id)
  )
);

drop policy if exists "tasks_delete_member_or_manager" on public.tasks;
create policy "tasks_delete_member_or_manager"
on public.tasks for delete
using (
  public.is_project_member(project_id)
  and (
    auth.uid() = user_id
    or public.is_project_manager(project_id)
  )
);

drop policy if exists "project_members_select_member" on public.project_members;
create policy "project_members_select_member"
on public.project_members for select
using (public.is_project_member(project_id));

drop policy if exists "project_members_insert_manager_or_owner_bootstrap" on public.project_members;
create policy "project_members_insert_manager_or_owner_bootstrap"
on public.project_members for insert
with check (
  public.is_project_manager(project_id)
  or (
    auth.uid() = user_id
    and role = 'owner'
    and exists (
      select 1
      from public.projects p
      where p.id = project_id
        and p.user_id = auth.uid()
    )
  )
);

drop policy if exists "project_members_update_manager" on public.project_members;
create policy "project_members_update_manager"
on public.project_members for update
using (public.is_project_manager(project_id))
with check (public.is_project_manager(project_id));

drop policy if exists "project_members_delete_manager_non_owner" on public.project_members;
create policy "project_members_delete_manager_non_owner"
on public.project_members for delete
using (
  public.is_project_manager(project_id)
  and role <> 'owner'
);

drop policy if exists "project_invites_select_member_or_recipient" on public.project_invites;
create policy "project_invites_select_member_or_recipient"
on public.project_invites for select
using (
  public.is_project_member(project_id)
  or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "project_invites_insert_manager" on public.project_invites;
create policy "project_invites_insert_manager"
on public.project_invites for insert
with check (
  public.is_project_manager(project_id)
  and invited_by = auth.uid()
);

drop policy if exists "project_invites_update_manager_or_recipient" on public.project_invites;
create policy "project_invites_update_manager_or_recipient"
on public.project_invites for update
using (
  public.is_project_manager(project_id)
  or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
)
with check (
  public.is_project_manager(project_id)
  or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "project_invites_delete_manager" on public.project_invites;
create policy "project_invites_delete_manager"
on public.project_invites for delete
using (public.is_project_manager(project_id));
