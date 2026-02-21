  -- Phase 2: Task comments + activity log + realtime-ready policies
  -- Run this after Phase 1 migration.

  create table if not exists public.task_comments (
    id uuid primary key default gen_random_uuid(),
    task_id uuid not null references public.tasks(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    body text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint task_comments_body_not_blank check (char_length(trim(body)) > 0)
  );

  create table if not exists public.task_activity (
    id bigserial primary key,
    task_id uuid not null references public.tasks(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    action text not null,
    meta jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );

  create index if not exists task_comments_task_idx on public.task_comments(task_id, created_at desc);
  create index if not exists task_comments_user_idx on public.task_comments(user_id);
  create index if not exists task_activity_task_idx on public.task_activity(task_id, created_at desc);
  create index if not exists task_activity_actor_idx on public.task_activity(actor_id);
  create index if not exists task_activity_action_idx on public.task_activity(action);

  create or replace function public.set_task_comments_updated_at()
  returns trigger
  language plpgsql
  as $$
  begin
    new.updated_at = now();
    return new;
  end;
  $$;

  drop trigger if exists trg_task_comments_updated_at on public.task_comments;
  create trigger trg_task_comments_updated_at
  before update on public.task_comments
  for each row execute function public.set_task_comments_updated_at();

  create or replace function public.log_task_activity_from_tasks()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $$
  begin
    if tg_op = 'INSERT' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        new.id,
        auth.uid(),
        'task_created',
        jsonb_build_object(
          'title', new.title,
          'status', new.status,
          'priority', new.priority,
          'project_id', new.project_id
        )
      );
      return new;
    elsif tg_op = 'UPDATE' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        new.id,
        auth.uid(),
        case
          when old.status is distinct from new.status then 'task_status_changed'
          else 'task_updated'
        end,
        jsonb_build_object(
          'before', to_jsonb(old),
          'after', to_jsonb(new)
        )
      );
      return new;
    elsif tg_op = 'DELETE' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        old.id,
        auth.uid(),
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

  drop trigger if exists trg_task_activity_from_tasks on public.tasks;
  create trigger trg_task_activity_from_tasks
  after insert or update or delete on public.tasks
  for each row execute function public.log_task_activity_from_tasks();

  create or replace function public.log_task_activity_from_comments()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $$
  begin
    if tg_op = 'INSERT' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        new.task_id,
        auth.uid(),
        'comment_added',
        jsonb_build_object('comment_id', new.id)
      );
      return new;
    elsif tg_op = 'UPDATE' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        new.task_id,
        auth.uid(),
        'comment_updated',
        jsonb_build_object('comment_id', new.id)
      );
      return new;
    elsif tg_op = 'DELETE' then
      insert into public.task_activity (task_id, actor_id, action, meta)
      values (
        old.task_id,
        auth.uid(),
        'comment_deleted',
        jsonb_build_object('comment_id', old.id)
      );
      return old;
    end if;

    return null;
  end;
  $$;

  drop trigger if exists trg_task_activity_from_comments on public.task_comments;
  create trigger trg_task_activity_from_comments
  after insert or update or delete on public.task_comments
  for each row execute function public.log_task_activity_from_comments();

  alter table public.task_comments enable row level security;
  alter table public.task_activity enable row level security;

  drop policy if exists "task_comments_select_member" on public.task_comments;
  create policy "task_comments_select_member"
  on public.task_comments for select
  using (
    exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.is_project_member(t.project_id)
    )
  );

  drop policy if exists "task_comments_insert_member" on public.task_comments;
  create policy "task_comments_insert_member"
  on public.task_comments for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.is_project_member(t.project_id)
        and coalesce(public.get_project_role(t.project_id), 'viewer') in ('owner', 'admin', 'member')
    )
  );

  drop policy if exists "task_comments_update_owner_or_manager" on public.task_comments;
  create policy "task_comments_update_owner_or_manager"
  on public.task_comments for update
  using (
    auth.uid() = user_id
    or exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.is_project_manager(t.project_id)
    )
  )
  with check (
    auth.uid() = user_id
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
    auth.uid() = user_id
    or exists (
      select 1
      from public.tasks t
      where t.id = task_comments.task_id
        and public.is_project_manager(t.project_id)
    )
  );

  drop policy if exists "task_activity_select_member" on public.task_activity;
  create policy "task_activity_select_member"
  on public.task_activity for select
  using (
    exists (
      select 1
      from public.tasks t
      where t.id = task_activity.task_id
        and public.is_project_member(t.project_id)
    )
  );
