-- Phase 7: assignees, attachments, calendar/reminder jobs, audit email enrichment
-- Run after prior migrations.

create extension if not exists pgcrypto;

-- 1) Task assignment
alter table public.tasks
  add column if not exists assignee_user_id uuid references auth.users(id) on delete set null;

create index if not exists tasks_project_assignee_idx
  on public.tasks(project_id, assignee_user_id);

update public.tasks
set assignee_user_id = user_id
where assignee_user_id is null;

create or replace function public.validate_task_assignee()
returns trigger
language plpgsql
as $$
begin
  if new.assignee_user_id is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.project_members pm
    where pm.project_id = new.project_id
      and pm.user_id = new.assignee_user_id
  ) then
    raise exception 'Assignee must be a project member.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_tasks_validate_assignee on public.tasks;
create trigger trg_tasks_validate_assignee
before insert or update of assignee_user_id, project_id on public.tasks
for each row execute function public.validate_task_assignee();

-- 2) Audit improvements (email in activity/comments)
alter table public.task_activity
  add column if not exists actor_email text;

update public.task_activity ta
set actor_email = u.email
from auth.users u
where ta.actor_id = u.id
  and ta.actor_email is null;

alter table public.task_comments
  add column if not exists user_email text;

update public.task_comments tc
set user_email = u.email
from auth.users u
where tc.user_id = u.id
  and tc.user_email is null;

create or replace function public.current_actor_email()
returns text
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  email_from_jwt text := nullif(trim(coalesce(auth.jwt() ->> 'email', '')), '');
  email_from_user text;
begin
  if email_from_jwt is not null then
    return lower(email_from_jwt);
  end if;

  select lower(u.email)
  into email_from_user
  from auth.users u
  where u.id = auth.uid()
  limit 1;

  return email_from_user;
end;
$$;

create or replace function public.set_task_comment_user_email()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.user_email is null then
    new.user_email := public.current_actor_email();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_task_comments_set_user_email on public.task_comments;
create trigger trg_task_comments_set_user_email
before insert on public.task_comments
for each row execute function public.set_task_comment_user_email();

create or replace function public.log_task_activity_from_tasks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      new.id,
      auth.uid(),
      public.current_actor_email(),
      'task_created',
      jsonb_build_object(
        'title', new.title,
        'status', new.status,
        'priority', new.priority,
        'project_id', new.project_id,
        'assignee_user_id', new.assignee_user_id
      )
    );
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      new.id,
      auth.uid(),
      public.current_actor_email(),
      case
        when old.status is distinct from new.status then 'task_status_changed'
        when old.assignee_user_id is distinct from new.assignee_user_id then 'task_assignee_changed'
        else 'task_updated'
      end,
      jsonb_build_object(
        'before', to_jsonb(old),
        'after', to_jsonb(new)
      )
    );
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      old.id,
      auth.uid(),
      public.current_actor_email(),
      'task_deleted',
      jsonb_build_object(
        'title', old.title,
        'status', old.status,
        'priority', old.priority,
        'project_id', old.project_id
      )
    );
    return old;
  end if;

  return null;
end;
$$;

create or replace function public.log_task_activity_from_comments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      new.task_id,
      auth.uid(),
      public.current_actor_email(),
      'comment_added',
      jsonb_build_object('comment_id', new.id)
    );
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      new.task_id,
      auth.uid(),
      public.current_actor_email(),
      'comment_updated',
      jsonb_build_object('comment_id', new.id)
    );
    return new;
  elsif tg_op = 'DELETE' then
    insert into public.task_activity (task_id, actor_id, actor_email, action, meta)
    values (
      old.task_id,
      auth.uid(),
      public.current_actor_email(),
      'comment_deleted',
      jsonb_build_object('comment_id', old.id)
    );
    return old;
  end if;

  return null;
end;
$$;

-- 3) Attachments metadata table + RLS
create table if not exists public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_by_email text,
  storage_path text not null unique,
  file_name text not null,
  mime_type text,
  file_size bigint not null default 0,
  created_at timestamptz not null default now(),
  constraint task_attachments_file_size_check check (file_size >= 0)
);

create index if not exists task_attachments_task_idx
  on public.task_attachments(task_id, created_at desc);

create index if not exists task_attachments_project_idx
  on public.task_attachments(project_id, created_at desc);

create or replace function public.validate_task_attachment_project()
returns trigger
language plpgsql
as $$
declare
  task_project_id uuid;
begin
  select t.project_id into task_project_id
  from public.tasks t
  where t.id = new.task_id;

  if task_project_id is null then
    raise exception 'Task not found for attachment.';
  end if;

  if task_project_id <> new.project_id then
    raise exception 'Attachment project_id must match task project_id.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_attachments_validate_project on public.task_attachments;
create trigger trg_task_attachments_validate_project
before insert or update of task_id, project_id on public.task_attachments
for each row execute function public.validate_task_attachment_project();

create or replace function public.set_task_attachment_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.uploaded_by is null then
    new.uploaded_by = auth.uid();
  end if;
  if new.uploaded_by_email is null then
    new.uploaded_by_email = public.current_actor_email();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_task_attachments_actor on public.task_attachments;
create trigger trg_task_attachments_actor
before insert on public.task_attachments
for each row execute function public.set_task_attachment_actor();

alter table public.task_attachments enable row level security;

drop policy if exists "task_attachments_select_member" on public.task_attachments;
create policy "task_attachments_select_member"
on public.task_attachments for select
using (public.is_project_member(project_id));

drop policy if exists "task_attachments_insert_contributor" on public.task_attachments;
create policy "task_attachments_insert_contributor"
on public.task_attachments for insert
with check (
  public.can_project_write(project_id)
  and uploaded_by = auth.uid()
);

drop policy if exists "task_attachments_delete_owner_or_manager" on public.task_attachments;
create policy "task_attachments_delete_owner_or_manager"
on public.task_attachments for delete
using (
  (uploaded_by = auth.uid() and public.can_project_write(project_id))
  or public.is_project_manager(project_id)
);

grant select, insert, delete on public.task_attachments to authenticated;

-- 4) Storage bucket + policies for task files
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-files', 'task-files', false, 10485760)
on conflict (id) do nothing;

create or replace function public.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
as $$
declare
  result uuid;
begin
  begin
    result := p_text::uuid;
  exception
    when others then
      return null;
  end;
  return result;
end;
$$;

drop policy if exists "task_files_select_member" on storage.objects;
create policy "task_files_select_member"
on storage.objects for select
using (
  bucket_id = 'task-files'
  and public.is_project_member(public.try_uuid(split_part(name, '/', 1)))
);

drop policy if exists "task_files_insert_contributor" on storage.objects;
create policy "task_files_insert_contributor"
on storage.objects for insert
with check (
  bucket_id = 'task-files'
  and public.can_project_write(public.try_uuid(split_part(name, '/', 1)))
);

drop policy if exists "task_files_delete_contributor" on storage.objects;
create policy "task_files_delete_contributor"
on storage.objects for delete
using (
  bucket_id = 'task-files'
  and public.can_project_write(public.try_uuid(split_part(name, '/', 1)))
);

-- 5) Reminder job runs
create table if not exists public.deadline_reminder_job_runs (
  id bigserial primary key,
  queued_count integer not null default 0,
  window_hours integer,
  triggered_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists deadline_reminder_job_runs_created_idx
  on public.deadline_reminder_job_runs(created_at desc);

create or replace function public.run_deadline_reminder_job(p_window_hours integer default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  queued integer := 0;
begin
  queued := public.enqueue_deadline_notifications(p_window_hours);

  insert into public.deadline_reminder_job_runs (queued_count, window_hours, triggered_by)
  values (queued, p_window_hours, auth.uid());

  return queued;
end;
$$;

grant execute on function public.run_deadline_reminder_job(integer) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'task_attachments'
  ) then
    alter publication supabase_realtime add table public.task_attachments;
  end if;
end $$;
