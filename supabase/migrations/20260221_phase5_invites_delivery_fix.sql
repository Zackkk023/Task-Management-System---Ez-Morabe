-- Phase 5 fix: project invite delivery and acceptance
-- Run this after phase1..phase5 migrations.

do $$
begin
  alter type public.notification_type add value if not exists 'project_invite';
exception
  when duplicate_object then null;
end $$;

create or replace function public.queue_project_invite_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recipient_user_id uuid;
begin
  -- If invited email has an existing auth user, create in-app notification.
  select u.id
  into recipient_user_id
  from auth.users u
  where lower(u.email) = lower(new.email)
  limit 1;

  if recipient_user_id is not null then
    insert into public.task_notifications (
      user_id,
      task_id,
      type,
      title,
      body,
      metadata,
      dedupe_key
    )
    values (
      recipient_user_id,
      null,
      'project_invite',
      'Project invite received',
      'You were invited to collaborate on a project.',
      jsonb_build_object(
        'project_id', new.project_id,
        'invite_token', new.token,
        'role', new.role,
        'invited_by', new.invited_by
      ),
      format('project_invite:%s', new.token)
    )
    on conflict (dedupe_key) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_queue_project_invite_notification on public.project_invites;
create trigger trg_queue_project_invite_notification
after insert on public.project_invites
for each row execute function public.queue_project_invite_notification();

create or replace function public.list_my_project_invites()
returns table (
  id uuid,
  project_id uuid,
  project_name text,
  email text,
  role public.project_role,
  token text,
  invited_by uuid,
  accepted_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  requester_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if requester_email = '' then
    raise exception 'Email claim missing in auth token.';
  end if;

  return query
  select
    pi.id,
    pi.project_id,
    p.name as project_name,
    pi.email,
    pi.role,
    pi.token,
    pi.invited_by,
    pi.accepted_at,
    pi.expires_at,
    pi.created_at
  from public.project_invites pi
  join public.projects p on p.id = pi.project_id
  where lower(pi.email) = requester_email
    and pi.accepted_at is null
    and pi.expires_at > now()
  order by pi.created_at desc;
end;
$$;

create or replace function public.accept_project_invite(p_token text)
returns public.project_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_row public.project_invites%rowtype;
  requester_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  requester_user_id uuid := auth.uid();
begin
  if requester_user_id is null then
    raise exception 'You must be logged in.';
  end if;

  if requester_email = '' then
    raise exception 'Email claim missing in auth token.';
  end if;

  if coalesce(trim(p_token), '') = '' then
    raise exception 'Invite token is required.';
  end if;

  select *
  into invite_row
  from public.project_invites
  where token = p_token
  for update;

  if invite_row.id is null then
    raise exception 'Invite not found.';
  end if;

  if lower(invite_row.email) <> requester_email then
    raise exception 'This invite does not belong to your account.';
  end if;

  if invite_row.accepted_at is not null then
    return invite_row;
  end if;

  if invite_row.expires_at <= now() then
    raise exception 'This invite has expired.';
  end if;

  insert into public.project_members (project_id, user_id, role, invited_by)
  values (invite_row.project_id, requester_user_id, invite_row.role, invite_row.invited_by)
  on conflict (project_id, user_id) do update
    set role = excluded.role;

  update public.project_invites
  set accepted_at = now()
  where id = invite_row.id
  returning * into invite_row;

  -- Clear any pending invite notification for this token/project.
  update public.task_notifications
  set is_read = true,
      read_at = now()
  where user_id = requester_user_id
    and type = 'project_invite'
    and (
      metadata ->> 'invite_token' = p_token
      or metadata ->> 'project_id' = invite_row.project_id::text
    );

  return invite_row;
end;
$$;

grant execute on function public.list_my_project_invites() to authenticated;
grant execute on function public.accept_project_invite(text) to authenticated;
