-- Phase 4: Notifications + reminders + realtime notifications
-- Run this after Phase 1, Phase 2, and Phase 3 migrations.

create extension if not exists pgcrypto;

do $$
begin
  create type public.notification_type as enum (
    'task_status_changed',
    'task_comment_added',
    'deadline_reminder',
    'task_overdue'
  );
exception
  when duplicate_object then null;
end $$;

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  push_enabled boolean not null default false,
  reminder_window_hours integer not null default 24,
  overdue_digest_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_preferences_window_hours_check
    check (reminder_window_hours between 1 and 168)
);

create table if not exists public.task_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  type public.notification_type not null,
  title text not null,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  dedupe_key text,
  created_at timestamptz not null default now()
);

create unique index if not exists task_notifications_dedupe_unique
  on public.task_notifications(dedupe_key)
  where dedupe_key is not null;

create index if not exists task_notifications_user_created_idx
  on public.task_notifications(user_id, created_at desc);

create index if not exists task_notifications_user_unread_idx
  on public.task_notifications(user_id, is_read, created_at desc);

create or replace function public.set_updated_at_timestamp()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_notification_preferences_updated_at on public.notification_preferences;
create trigger trg_notification_preferences_updated_at
before update on public.notification_preferences
for each row execute function public.set_updated_at_timestamp();

create or replace function public.sync_notification_read_at()
returns trigger
language plpgsql
as $$
begin
  if new.is_read and not old.is_read then
    new.read_at = coalesce(new.read_at, now());
  elsif not new.is_read then
    new.read_at = null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_task_notifications_read_at on public.task_notifications;
create trigger trg_task_notifications_read_at
before update of is_read on public.task_notifications
for each row execute function public.sync_notification_read_at();

create or replace function public.queue_task_status_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from new.status then
    insert into public.task_notifications (
      user_id,
      task_id,
      type,
      title,
      body,
      metadata
    )
    values (
      new.user_id,
      new.id,
      'task_status_changed',
      'Task status updated',
      format('"%s" moved to %s.', new.title, new.status),
      jsonb_build_object(
        'task_id', new.id,
        'old_status', old.status,
        'new_status', new.status,
        'actor_id', auth.uid()
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_queue_task_status_notification on public.tasks;
create trigger trg_queue_task_status_notification
after update of status on public.tasks
for each row execute function public.queue_task_status_notification();

create or replace function public.queue_task_comment_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_id uuid;
  owner_title text;
begin
  select t.user_id, t.title
  into owner_id, owner_title
  from public.tasks t
  where t.id = new.task_id;

  if owner_id is null then
    return new;
  end if;

  if owner_id <> new.user_id then
    insert into public.task_notifications (
      user_id,
      task_id,
      type,
      title,
      body,
      metadata
    )
    values (
      owner_id,
      new.task_id,
      'task_comment_added',
      'New task comment',
      format('Someone commented on "%s".', owner_title),
      jsonb_build_object(
        'task_id', new.task_id,
        'comment_id', new.id,
        'actor_id', new.user_id
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_queue_task_comment_notification on public.task_comments;
create trigger trg_queue_task_comment_notification
after insert on public.task_comments
for each row execute function public.queue_task_comment_notification();

create or replace function public.enqueue_deadline_notifications(p_window_hours integer default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_count integer := 0;
  due_soon_count integer := 0;
  overdue_count integer := 0;
begin
  insert into public.task_notifications (
    user_id,
    task_id,
    type,
    title,
    body,
    metadata,
    dedupe_key
  )
  select
    t.user_id,
    t.id,
    'deadline_reminder',
    'Task deadline reminder',
    format('"%s" is due at %s.', t.title, to_char(t.deadline, 'YYYY-MM-DD HH24:MI TZ')),
    jsonb_build_object(
      'task_id', t.id,
      'deadline', t.deadline
    ),
    format(
      'deadline:%s:%s',
      t.id,
      to_char(date_trunc('hour', t.deadline at time zone 'UTC'), 'YYYYMMDDHH24')
    )
  from public.tasks t
  left join public.notification_preferences np
    on np.user_id = t.user_id
  where t.deadline is not null
    and t.status <> 'completed'
    and coalesce(np.in_app_enabled, true)
    and t.deadline > now()
    and t.deadline <= (
      now() + make_interval(hours => coalesce(p_window_hours, np.reminder_window_hours, 24))
    )
  on conflict (dedupe_key) do nothing;

  get diagnostics due_soon_count = row_count;

  insert into public.task_notifications (
    user_id,
    task_id,
    type,
    title,
    body,
    metadata,
    dedupe_key
  )
  select
    t.user_id,
    t.id,
    'task_overdue',
    'Task overdue',
    format('"%s" is overdue (deadline: %s).', t.title, to_char(t.deadline, 'YYYY-MM-DD HH24:MI TZ')),
    jsonb_build_object(
      'task_id', t.id,
      'deadline', t.deadline
    ),
    format(
      'overdue:%s:%s',
      t.id,
      to_char(current_date, 'YYYYMMDD')
    )
  from public.tasks t
  left join public.notification_preferences np
    on np.user_id = t.user_id
  where t.deadline is not null
    and t.status <> 'completed'
    and coalesce(np.in_app_enabled, true)
    and coalesce(np.overdue_digest_enabled, true)
    and t.deadline <= now()
  on conflict (dedupe_key) do nothing;

  get diagnostics overdue_count = row_count;
  inserted_count := due_soon_count + overdue_count;

  return inserted_count;
end;
$$;

grant execute on function public.enqueue_deadline_notifications(integer) to authenticated;

alter table public.notification_preferences enable row level security;
alter table public.task_notifications enable row level security;

drop policy if exists "notification_preferences_select_own" on public.notification_preferences;
create policy "notification_preferences_select_own"
on public.notification_preferences for select
using (auth.uid() = user_id);

drop policy if exists "notification_preferences_insert_own" on public.notification_preferences;
create policy "notification_preferences_insert_own"
on public.notification_preferences for insert
with check (auth.uid() = user_id);

drop policy if exists "notification_preferences_update_own" on public.notification_preferences;
create policy "notification_preferences_update_own"
on public.notification_preferences for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "task_notifications_select_own" on public.task_notifications;
create policy "task_notifications_select_own"
on public.task_notifications for select
using (auth.uid() = user_id);

drop policy if exists "task_notifications_update_own" on public.task_notifications;
create policy "task_notifications_update_own"
on public.task_notifications for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "task_notifications_delete_own" on public.task_notifications;
create policy "task_notifications_delete_own"
on public.task_notifications for delete
using (auth.uid() = user_id);

grant select, insert, update on public.notification_preferences to authenticated;
grant select, update, delete on public.task_notifications to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'task_notifications'
  ) then
    alter publication supabase_realtime add table public.task_notifications;
  end if;
end $$;
