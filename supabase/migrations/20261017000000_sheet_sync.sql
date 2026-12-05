-- Stage 4: schedule from the Google Sheet, unclear entries, usage limits.
-- The "sync-sheet" Edge Function parses every tab named P<number> (machines
-- come from the "nr.N" headers) and hands the result to apply_schedule().

-- ---------------------------------------------------------------------------
-- Settings: sheet link and limits (per room, all machines together)
-- ---------------------------------------------------------------------------

alter table public.settings
  add column sheet_url text check (
    sheet_url is null or sheet_url ~ '^https://docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]{20,}'
  ),
  add column weekly_limit_hours integer default 6 check (weekly_limit_hours between 1 and 126);

-- Either limit can be switched off (null).
alter table public.settings alter column daily_limit_hours drop not null;

grant update (sheet_url, weekly_limit_hours) on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- Schedule slots: any machine number, normalized value kept for re-matching
-- ---------------------------------------------------------------------------

alter table public.schedule_slots drop constraint schedule_slots_machine_check;
alter table public.schedule_slots add constraint schedule_slots_machine_check check (machine between 1 and 9);
alter table public.schedule_slots add column normalized_value text not null default '';
update public.schedule_slots set normalized_value = coalesce(room_code, '');
alter table public.schedule_slots alter column normalized_value drop default;
alter table public.schedule_slots add column sheet_tab text;

create index schedule_slots_date_idx on public.schedule_slots (slot_date);
create index schedule_slots_normalized_idx on public.schedule_slots (normalized_value) where status <> 'ok';

-- ---------------------------------------------------------------------------
-- Entries the app does not guess ("do wyjaśnienia")
-- ---------------------------------------------------------------------------

create table public.sheet_issues (
  normalized_value text primary key,
  example_raw text not null,
  kind text not null check (kind in ('unknown', 'ambiguous')),
  candidates text[] not null default '{}',
  occurrences integer not null default 0,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  -- 'alias' = mapped to a room (room_aliases), 'room' = added as a new room,
  -- 'ignored' = not a room (e.g. "ss").
  resolution text check (resolution in ('alias', 'room', 'ignored')),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  check ((resolution is null) = (resolved_at is null))
);

create table public.sheet_sync_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('ok', 'unchanged', 'error')),
  tabs text[] not null default '{}',
  slots integer not null default 0,
  issues integer not null default 0,
  content_hash text,
  error text check (char_length(error) <= 500)
);

create index sheet_sync_runs_started_idx on public.sheet_sync_runs (started_at desc);

alter table public.sheet_issues enable row level security;
alter table public.sheet_sync_runs enable row level security;
revoke all on public.sheet_issues, public.sheet_sync_runs from anon, authenticated;
grant select on public.sheet_issues, public.sheet_sync_runs to authenticated;
grant all on public.sheet_issues, public.sheet_sync_runs to service_role;

create policy sheet_issues_admin on public.sheet_issues
  for select to authenticated using ((select public.is_admin()));
create policy sheet_sync_runs_admin on public.sheet_sync_runs
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Applying a parsed sheet (service role only)
-- ---------------------------------------------------------------------------

-- slots: [{slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab}]
-- issues: [{normalized_value, example_raw, kind, candidates, occurrences}]
-- Replaces the slots of every date present in the sheet; dates that are no
-- longer in the sheet (old weeks) stay as history for limits and linking.
create function public.apply_schedule(slots jsonb, issues jsonb, dates date[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  delete from public.schedule_slots s
   where s.slot_date = any (dates)
     and not exists (
       select 1 from jsonb_to_recordset(slots) as x(slot_date date, hour smallint, machine smallint)
        where x.slot_date = s.slot_date and x.hour = s.hour and x.machine = s.machine
     );

  insert into public.schedule_slots
    (slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab, synced_at)
  select x.slot_date, x.hour, x.machine, x.raw_value, x.normalized_value, x.room_code, x.status, x.sheet_tab, now()
    from jsonb_to_recordset(slots) as x(
      slot_date date, hour smallint, machine smallint, raw_value text, normalized_value text,
      room_code text, status text, sheet_tab text
    )
  on conflict (slot_date, hour, machine) do update
    set raw_value = excluded.raw_value, normalized_value = excluded.normalized_value,
        room_code = excluded.room_code, status = excluded.status, sheet_tab = excluded.sheet_tab,
        synced_at = excluded.synced_at;
  get diagnostics changed = row_count;

  insert into public.sheet_issues (normalized_value, example_raw, kind, candidates, occurrences)
  select x.normalized_value, x.example_raw, x.kind, coalesce(x.candidates, '{}'), x.occurrences
    from jsonb_to_recordset(issues) as x(
      normalized_value text, example_raw text, kind text, candidates text[], occurrences integer
    )
  on conflict (normalized_value) do update
    set example_raw = excluded.example_raw, kind = excluded.kind, candidates = excluded.candidates,
        occurrences = excluded.occurrences, last_seen = now();
  return changed;
end;
$$;

revoke execute on function public.apply_schedule(jsonb, jsonb, date[]) from public, anon, authenticated;
grant execute on function public.apply_schedule(jsonb, jsonb, date[]) to service_role;

-- ---------------------------------------------------------------------------
-- Admin decisions on unclear entries
-- ---------------------------------------------------------------------------

-- Map an unclear value to a room: future syncs match it via room_aliases and
-- existing slots are fixed right away.
create function public.resolve_sheet_issue(normalized_value text, room_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rooms r where r.code = resolve_sheet_issue.room_code) then
    raise exception 'Nie ma takiego pokoju' using errcode = '22023';
  end if;

  insert into public.room_aliases (normalized_raw, room_code, created_by)
  values (resolve_sheet_issue.normalized_value, resolve_sheet_issue.room_code, me.id)
  on conflict (normalized_raw) do update set room_code = excluded.room_code, created_by = excluded.created_by;

  update public.schedule_slots s
     set room_code = resolve_sheet_issue.room_code, status = 'ok'
   where s.normalized_value = resolve_sheet_issue.normalized_value;

  update public.sheet_issues i
     set resolution = 'alias', resolved_at = now(), resolved_by = me.id
   where i.normalized_value = resolve_sheet_issue.normalized_value;
end;
$$;

-- "Not a room" (e.g. "ss", "awaria"): stop listing it; slots stay unassigned.
create function public.ignore_sheet_issue(normalized_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  update public.sheet_issues i
     set resolution = 'ignored', resolved_at = now(), resolved_by = me.id
   where i.normalized_value = ignore_sheet_issue.normalized_value;
end;
$$;

-- Values from the sheet that are real rooms missing from the list: add them
-- as rooms (codes are already normalized by the app; the rooms table checks
-- the format) and fix the existing slots right away.
create function public.accept_sheet_rooms(codes text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  added integer;
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  insert into public.rooms (code) select distinct unnest(codes) on conflict (code) do nothing;
  get diagnostics added = row_count;

  update public.schedule_slots s
     set room_code = s.normalized_value, status = 'ok'
   where s.status <> 'ok' and s.normalized_value = any (codes);

  update public.sheet_issues i
     set resolution = 'room', resolved_at = now(), resolved_by = me.id
   where i.normalized_value = any (codes) and i.resolved_at is null;
  return added;
end;
$$;

revoke execute on function public.resolve_sheet_issue(text, text), public.ignore_sheet_issue(text),
  public.accept_sheet_rooms(text[])
  from public, anon;
grant execute on function public.resolve_sheet_issue(text, text), public.ignore_sheet_issue(text),
  public.accept_sheet_rooms(text[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- Limit violations: hours per room per day and per week (Mon–Sun), all machines
-- ---------------------------------------------------------------------------

create function public.limit_violations(from_date date, to_date date)
returns table (room_code text, period text, period_start date, hours integer, limit_hours integer)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select daily_limit_hours, weekly_limit_hours from public.settings),
  daily as (
    select sl.room_code, 'day'::text as period, sl.slot_date as period_start, count(*)::integer as hours
      from public.schedule_slots sl
     where sl.status = 'ok' and sl.slot_date between from_date and to_date
     group by sl.room_code, sl.slot_date
  ),
  weekly as (
    select sl.room_code, 'week'::text as period, date_trunc('week', sl.slot_date)::date as period_start,
           count(*)::integer as hours
      from public.schedule_slots sl
     where sl.status = 'ok'
       and sl.slot_date between date_trunc('week', from_date)::date and to_date
     group by sl.room_code, date_trunc('week', sl.slot_date)
  )
  select d.room_code, d.period, d.period_start, d.hours, s.daily_limit_hours
    from daily d, s where s.daily_limit_hours is not null and d.hours > s.daily_limit_hours
  union all
  select w.room_code, w.period, w.period_start, w.hours, s.weekly_limit_hours
    from weekly w, s where s.weekly_limit_hours is not null and w.hours > s.weekly_limit_hours
  order by period_start desc, hours desc;
$$;

revoke execute on function public.limit_violations(date, date) from public, anon, authenticated;
grant execute on function public.limit_violations(date, date) to service_role;

-- Admin-facing wrapper.
create function public.admin_limit_violations(from_date date, to_date date)
returns table (room_code text, period text, period_start date, hours integer, limit_hours integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  return query select * from public.limit_violations(from_date, to_date);
end;
$$;

revoke execute on function public.admin_limit_violations(date, date) from public, anon;
grant execute on function public.admin_limit_violations(date, date) to authenticated;

select cron.schedule('sync-sheet', '*/5 * * * *', $$ select public.invoke_edge_function('sync-sheet') $$);
