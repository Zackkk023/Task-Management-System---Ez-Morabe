-- Phase 5: Reporting and analytics
-- Run this after Phase 1-4 migrations.

create index if not exists tasks_project_status_idx
  on public.tasks(project_id, status);

create index if not exists tasks_project_user_status_idx
  on public.tasks(project_id, user_id, status);

create index if not exists tasks_deadline_status_idx
  on public.tasks(deadline, status);

create or replace function public.report_project_progress(p_project_id uuid default null)
returns table (
  project_id uuid,
  project_name text,
  total_tasks bigint,
  completed_tasks bigint,
  pending_tasks bigint,
  in_progress_tasks bigint,
  overdue_tasks bigint,
  completion_rate numeric(5,2)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_project_id is not null and not public.is_project_member(p_project_id) then
    raise exception 'Not authorized to access this project report.';
  end if;

  return query
  with member_projects as (
    select p.id, p.name
    from public.projects p
    where (
      p_project_id is null
      and public.is_project_member(p.id)
    ) or p.id = p_project_id
  )
  select
    mp.id as project_id,
    mp.name as project_name,
    count(t.id) as total_tasks,
    count(*) filter (where t.status = 'completed') as completed_tasks,
    count(*) filter (where t.status = 'pending') as pending_tasks,
    count(*) filter (where t.status = 'in-progress') as in_progress_tasks,
    count(*) filter (where t.deadline is not null and t.deadline < now() and t.status <> 'completed') as overdue_tasks,
    case
      when count(t.id) = 0 then 0::numeric(5,2)
      else round((count(*) filter (where t.status = 'completed')::numeric / count(t.id)::numeric) * 100, 2)::numeric(5,2)
    end as completion_rate
  from member_projects mp
  left join public.tasks t
    on t.project_id = mp.id
  group by mp.id, mp.name
  order by mp.name;
end;
$$;

create or replace function public.report_member_performance(p_project_id uuid default null)
returns table (
  project_id uuid,
  user_id uuid,
  total_tasks bigint,
  completed_tasks bigint,
  pending_tasks bigint,
  in_progress_tasks bigint,
  overdue_tasks bigint,
  completion_rate numeric(5,2)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_project_id is not null and not public.is_project_member(p_project_id) then
    raise exception 'Not authorized to access this project report.';
  end if;

  return query
  with member_projects as (
    select p.id
    from public.projects p
    where (
      p_project_id is null
      and public.is_project_member(p.id)
    ) or p.id = p_project_id
  )
  select
    t.project_id,
    t.user_id,
    count(*) as total_tasks,
    count(*) filter (where t.status = 'completed') as completed_tasks,
    count(*) filter (where t.status = 'pending') as pending_tasks,
    count(*) filter (where t.status = 'in-progress') as in_progress_tasks,
    count(*) filter (where t.deadline is not null and t.deadline < now() and t.status <> 'completed') as overdue_tasks,
    case
      when count(*) = 0 then 0::numeric(5,2)
      else round((count(*) filter (where t.status = 'completed')::numeric / count(*)::numeric) * 100, 2)::numeric(5,2)
    end as completion_rate
  from public.tasks t
  where t.project_id in (select id from member_projects)
  group by t.project_id, t.user_id
  order by completion_rate desc, completed_tasks desc;
end;
$$;

grant execute on function public.report_project_progress(uuid) to authenticated;
grant execute on function public.report_member_performance(uuid) to authenticated;
