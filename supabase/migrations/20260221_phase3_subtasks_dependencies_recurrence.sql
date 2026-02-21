-- Phase 3: Subtasks + task dependencies + recurring tasks
-- Run this after Phase 1 and Phase 2 migrations.

create extension if not exists pgcrypto;

do $$
begin
  create type public.task_recurrence_kind as enum ('none', 'daily', 'weekly', 'monthly');
exception
  when duplicate_object then null;
end $$;

alter table public.tasks
  add column if not exists parent_task_id uuid,
  add column if not exists recurrence_kind public.task_recurrence_kind not null default 'none',
  add column if not exists recurrence_interval integer not null default 1,
  add column if not exists recurrence_end_at timestamptz,
  add column if not exists next_due_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tasks_parent_task_id_fkey'
  ) then
    alter table public.tasks
      add constraint tasks_parent_task_id_fkey
      foreign key (parent_task_id)
      references public.tasks(id)
      on delete cascade;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tasks_recurrence_interval_check'
  ) then
    alter table public.tasks
      add constraint tasks_recurrence_interval_check
      check (recurrence_interval >= 1);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tasks_parent_not_self_check'
  ) then
    alter table public.tasks
      add constraint tasks_parent_not_self_check
      check (parent_task_id is null or parent_task_id <> id);
  end if;
end $$;

update public.tasks
set next_due_at = deadline
where next_due_at is null
  and deadline is not null;

create index if not exists tasks_parent_task_idx on public.tasks(parent_task_id);
create index if not exists tasks_recurrence_due_idx on public.tasks(recurrence_kind, next_due_at);

create table if not exists public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint task_dependencies_not_self check (task_id <> depends_on_task_id),
  unique (task_id, depends_on_task_id)
);

create index if not exists task_dependencies_task_idx on public.task_dependencies(task_id);
create index if not exists task_dependencies_depends_on_idx on public.task_dependencies(depends_on_task_id);

create or replace function public.validate_task_parent()
returns trigger
language plpgsql
as $$
declare
  parent_project_id uuid;
begin
  if new.parent_task_id is null then
    return new;
  end if;

  if new.parent_task_id = new.id then
    raise exception 'A task cannot be its own parent.';
  end if;

  select t.project_id into parent_project_id
  from public.tasks t
  where t.id = new.parent_task_id;

  if parent_project_id is null then
    raise exception 'Parent task not found.';
  end if;

  if parent_project_id <> new.project_id then
    raise exception 'Parent task must belong to the same project.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_validate_parent on public.tasks;
create trigger trg_tasks_validate_parent
before insert or update of parent_task_id, project_id on public.tasks
for each row execute function public.validate_task_parent();

create or replace function public.validate_task_dependency()
returns trigger
language plpgsql
as $$
declare
  task_project_id uuid;
  depends_project_id uuid;
begin
  if new.task_id = new.depends_on_task_id then
    raise exception 'A task cannot depend on itself.';
  end if;

  select t.project_id into task_project_id
  from public.tasks t
  where t.id = new.task_id;

  if task_project_id is null then
    raise exception 'Task not found.';
  end if;

  select t.project_id into depends_project_id
  from public.tasks t
  where t.id = new.depends_on_task_id;

  if depends_project_id is null then
    raise exception 'Dependency task not found.';
  end if;

  if task_project_id <> depends_project_id then
    raise exception 'Dependencies must stay within one project.';
  end if;

  if exists (
    with recursive chain as (
      select td.depends_on_task_id
      from public.task_dependencies td
      where td.task_id = new.depends_on_task_id
      union
      select td.depends_on_task_id
      from public.task_dependencies td
      join chain c on c.depends_on_task_id = td.task_id
    )
    select 1
    from chain
    where depends_on_task_id = new.task_id
  ) then
    raise exception 'Dependency cycle detected.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_dependencies_validate on public.task_dependencies;
create trigger trg_task_dependencies_validate
before insert or update of task_id, depends_on_task_id on public.task_dependencies
for each row execute function public.validate_task_dependency();

create or replace function public.enforce_task_dependencies_before_status_update()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('in-progress', 'completed')
     and old.status is distinct from new.status
     and exists (
       select 1
       from public.task_dependencies td
       join public.tasks blocker on blocker.id = td.depends_on_task_id
       where td.task_id = new.id
         and blocker.status <> 'completed'
     ) then
    raise exception 'Complete dependency tasks before changing this task status.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_enforce_dependencies on public.tasks;
create trigger trg_tasks_enforce_dependencies
before update of status on public.tasks
for each row execute function public.enforce_task_dependencies_before_status_update();

create or replace function public.compute_next_due_at(
  p_anchor timestamptz,
  p_kind public.task_recurrence_kind,
  p_interval integer
)
returns timestamptz
language plpgsql
stable
as $$
declare
  base_due timestamptz := coalesce(p_anchor, now());
  safe_interval integer := greatest(coalesce(p_interval, 1), 1);
begin
  case p_kind
    when 'daily' then
      return base_due + make_interval(days => safe_interval);
    when 'weekly' then
      return base_due + make_interval(days => safe_interval * 7);
    when 'monthly' then
      return base_due + make_interval(months => safe_interval);
    else
      return null;
  end case;
end;
$$;

create or replace function public.create_next_recurring_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  next_due timestamptz;
begin
  if new.status = 'completed'
     and old.status is distinct from new.status
     and new.recurrence_kind <> 'none' then
    next_due := public.compute_next_due_at(
      coalesce(new.next_due_at, new.deadline, now()),
      new.recurrence_kind,
      new.recurrence_interval
    );

    if next_due is null then
      return new;
    end if;

    if new.recurrence_end_at is not null and next_due > new.recurrence_end_at then
      return new;
    end if;

    insert into public.tasks (
      user_id,
      project_id,
      parent_task_id,
      title,
      description,
      status,
      priority,
      deadline,
      recurrence_kind,
      recurrence_interval,
      recurrence_end_at,
      next_due_at
    )
    values (
      new.user_id,
      new.project_id,
      new.parent_task_id,
      new.title,
      new.description,
      'pending',
      new.priority,
      next_due,
      new.recurrence_kind,
      new.recurrence_interval,
      new.recurrence_end_at,
      next_due
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_create_next_recurring on public.tasks;
create trigger trg_tasks_create_next_recurring
after update of status on public.tasks
for each row execute function public.create_next_recurring_task();

alter table public.task_dependencies enable row level security;

drop policy if exists "task_dependencies_select_member" on public.task_dependencies;
create policy "task_dependencies_select_member"
on public.task_dependencies for select
using (
  exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_member(t.project_id)
  )
);

drop policy if exists "task_dependencies_insert_contributor" on public.task_dependencies;
create policy "task_dependencies_insert_contributor"
on public.task_dependencies for insert
with check (
  created_by = auth.uid()
  and exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_member(t.project_id)
      and coalesce(public.get_project_role(t.project_id), 'viewer') in ('owner', 'admin', 'member')
  )
);

drop policy if exists "task_dependencies_update_creator_or_manager" on public.task_dependencies;
create policy "task_dependencies_update_creator_or_manager"
on public.task_dependencies for update
using (
  created_by = auth.uid()
  or exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_manager(t.project_id)
  )
)
with check (
  created_by = auth.uid()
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
  created_by = auth.uid()
  or exists (
    select 1
    from public.tasks t
    where t.id = task_dependencies.task_id
      and public.is_project_manager(t.project_id)
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'task_dependencies'
  ) then
    alter publication supabase_realtime add table public.task_dependencies;
  end if;
end $$;
