-- Phase 6: Role permission hardening (viewer = strict read-only)
-- Run after prior phase migrations.

create or replace function public.can_project_write(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_project_role(p_project_id), 'viewer') in ('owner', 'admin', 'member')
$$;

-- Tasks: viewers must not update/delete.
drop policy if exists "tasks_update_member_or_manager" on public.tasks;
create policy "tasks_update_member_or_manager"
on public.tasks for update
using (
  public.is_project_member(project_id)
  and (
    public.is_project_manager(project_id)
    or (
      auth.uid() = user_id
      and public.can_project_write(project_id)
    )
  )
)
with check (
  public.is_project_member(project_id)
  and (
    public.is_project_manager(project_id)
    or (
      auth.uid() = user_id
      and public.can_project_write(project_id)
    )
  )
);

drop policy if exists "tasks_delete_member_or_manager" on public.tasks;
create policy "tasks_delete_member_or_manager"
on public.tasks for delete
using (
  public.is_project_member(project_id)
  and (
    public.is_project_manager(project_id)
    or (
      auth.uid() = user_id
      and public.can_project_write(project_id)
    )
  )
);

-- Task comments: viewers can read, but cannot update/delete own comments.
drop policy if exists "task_comments_update_owner_or_manager" on public.task_comments;
create policy "task_comments_update_owner_or_manager"
on public.task_comments for update
using (
  (
    auth.uid() = user_id
    and exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_comments.task_id
      and public.is_project_manager(t.project_id)
  )
)
with check (
  (
    auth.uid() = user_id
    and exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_comments.task_id
      and public.is_project_manager(t.project_id)
  )
);

drop policy if exists "task_comments_delete_owner_or_manager" on public.task_comments;
create policy "task_comments_delete_owner_or_manager"
on public.task_comments for delete
using (
  (
    auth.uid() = user_id
    and exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_comments.task_id
      and public.is_project_manager(t.project_id)
  )
);

-- Dependencies: viewers can read but cannot mutate.
drop policy if exists "task_dependencies_update_creator_or_manager" on public.task_dependencies;
create policy "task_dependencies_update_creator_or_manager"
on public.task_dependencies for update
using (
  (
    created_by = auth.uid()
    and exists (
      select 1
      from public.tasks t
      where t.id = task_dependencies.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_manager(t.project_id)
  )
)
with check (
  (
    created_by = auth.uid()
    and exists (
      select 1
      from public.tasks t
      where t.id = task_dependencies.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_manager(t.project_id)
  )
);

drop policy if exists "task_dependencies_delete_creator_or_manager" on public.task_dependencies;
create policy "task_dependencies_delete_creator_or_manager"
on public.task_dependencies for delete
using (
  (
    created_by = auth.uid()
    and exists (
      select 1
      from public.tasks t
      where t.id = task_dependencies.task_id
        and public.can_project_write(t.project_id)
    )
  )
  or exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_manager(t.project_id)
  )
);
