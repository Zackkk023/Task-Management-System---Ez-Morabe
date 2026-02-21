-- Phase 6: Explicit task edit/delete permission rules
-- Run after phase6_viewer_readonly_hardening.sql

-- Clear rules:
-- 1) owner/admin: can edit/delete any task in the project
-- 2) member: can edit/delete only their own tasks
-- 3) viewer: cannot edit/delete any tasks

create or replace function public.can_edit_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and public.is_project_member(t.project_id)
      and (
        public.is_project_manager(t.project_id)
        or (
          auth.uid() = t.user_id
          and coalesce(public.get_project_role(t.project_id), 'viewer') in ('owner', 'admin', 'member')
        )
      )
  )
$$;

create or replace function public.can_delete_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and public.is_project_member(t.project_id)
      and (
        public.is_project_manager(t.project_id)
        or (
          auth.uid() = t.user_id
          and coalesce(public.get_project_role(t.project_id), 'viewer') in ('owner', 'admin', 'member')
        )
      )
  )
$$;

drop policy if exists "tasks_update_member_or_manager" on public.tasks;
create policy "tasks_update_member_or_manager"
on public.tasks for update
using (public.can_edit_task(id))
with check (public.can_edit_task(id));

drop policy if exists "tasks_delete_member_or_manager" on public.tasks;
create policy "tasks_delete_member_or_manager"
on public.tasks for delete
using (public.can_delete_task(id));
