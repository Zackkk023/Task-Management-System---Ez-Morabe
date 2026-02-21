-- Phase 4 hotfix: make dedupe_key ON CONFLICT compatible
-- Run after 20260221_phase4_notifications_and_reminders.sql

-- Remove the partial unique index that cannot be inferred by
-- `on conflict (dedupe_key) do nothing`.
drop index if exists public.task_notifications_dedupe_unique;

-- Keep only one row per non-null dedupe key before creating the full unique constraint.
with ranked as (
  select
    ctid,
    row_number() over (
      partition by dedupe_key
      order by created_at desc, id desc
    ) as rn
  from public.task_notifications
  where dedupe_key is not null
)
delete from public.task_notifications t
using ranked r
where t.ctid = r.ctid
  and r.rn > 1;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'task_notifications_dedupe_key_unique'
      and conrelid = 'public.task_notifications'::regclass
  ) then
    alter table public.task_notifications
      add constraint task_notifications_dedupe_key_unique unique (dedupe_key);
  end if;
end $$;
