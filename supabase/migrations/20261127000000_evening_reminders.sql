-- Reminders to collect laundry come in the evening, at a fixed time, from the
-- day after it was hung up: one a night while it hangs. Laundry hung up between
-- midnight and the start of the day (06:00) counts to the day before. The admin
-- hears about it on the second evening. Times are Europe/Warsaw (Postgres keeps
-- 19:30 at 19:30 across the change of time). The old timing (12 h, then 4/2/1 h,
-- the admin after 24 h) goes; quiet hours stay for reports and booking changes.

alter table public.settings
  -- The evening reminder's local time.
  add column collect_reminder_time time not null default '19:30',
  -- Laundry hung up before this time counts to the day before.
  add column day_boundary_time time not null default '06:00'
    constraint settings_day_boundary_check check (day_boundary_time between '00:00' and '12:00'),
  -- The evening on which admins are told (with that evening's reminder).
  add column admin_escalation_evening smallint not null default 2
    constraint settings_admin_escalation_evening_check check (admin_escalation_evening between 1 and 7);

grant select, update (collect_reminder_time, day_boundary_time, admin_escalation_evening)
  on public.settings to authenticated;

alter table public.settings
  drop column first_reminder_minutes,
  drop column repeat_interval_minutes,
  drop column admin_escalation_minutes;

-- Evening n (1, 2, ...) of laundry hung up at `started_at`: the laundry's day
-- plus n days, at the reminder time, in Warsaw.
create function public.collect_reminder_at(started_at timestamptz, evening integer)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ((((collect_reminder_at.started_at at time zone 'Europe/Warsaw') - s.day_boundary_time::interval)::date
           + collect_reminder_at.evening) + s.collect_reminder_time) at time zone 'Europe/Warsaw'
    from public.settings s;
$$;

-- How many evenings have passed by `at_time` (0 before the first one).
create function public.collect_evenings_passed(started_at timestamptz, at_time timestamptz default now())
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(0,
           ((collect_evenings_passed.at_time at time zone 'Europe/Warsaw')::date
             - (((collect_evenings_passed.started_at at time zone 'Europe/Warsaw') - s.day_boundary_time::interval)::date))
           - case when (collect_evenings_passed.at_time at time zone 'Europe/Warsaw')::time < s.collect_reminder_time
                  then 1 else 0 end)
    from public.settings s;
$$;

-- The evening whose reminder is due now: its time has passed, at most 3 hours
-- ago (a reminder the function missed is not sent in the middle of the night).
create function public.collect_evening_due(started_at timestamptz, at_time timestamptz default now())
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when n >= 1 and collect_evening_due.at_time < public.collect_reminder_at(collect_evening_due.started_at, n) + interval '3 hours'
      then n
    else 0
  end
    from (select public.collect_evenings_passed(collect_evening_due.started_at, collect_evening_due.at_time) as n) x;
$$;

revoke execute on function public.collect_reminder_at(timestamptz, integer) from public, anon;
revoke execute on function public.collect_evenings_passed(timestamptz, timestamptz) from public, anon;
revoke execute on function public.collect_evening_due(timestamptz, timestamptz) from public, anon;
grant execute on function public.collect_reminder_at(timestamptz, integer) to authenticated, service_role;
grant execute on function public.collect_evenings_passed(timestamptz, timestamptz) to authenticated, service_role;
grant execute on function public.collect_evening_due(timestamptz, timestamptz) to service_role;

-- For the reminders function: hanging laundry with an evening due now, whether
-- that evening's reminder went out, and whether admins are to be told.
drop function public.reminder_state();
create function public.reminder_state()
returns table (
  session_id uuid, room_code text, started_at timestamptz,
  due_evening integer, reminded boolean, reminders_sent integer, escalate boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.room_code, d.started_at, e.n,
         exists (select 1 from public.notification_dispatches x
                  where x.session_id = d.id and x.kind = 'reminder' and x.seq = e.n),
         (select count(*)::integer from public.notification_dispatches x
           where x.session_id = d.id and x.kind = 'reminder'),
         e.n >= s.admin_escalation_evening
           and not exists (select 1 from public.notification_dispatches x
                            where x.session_id = d.id and x.kind = 'escalation')
    from public.drying_sessions d
   cross join public.settings s
   cross join lateral (select public.collect_evening_due(d.started_at) as n) e
   where d.collected_at is null
     and e.n > 0;
$$;

revoke execute on function public.reminder_state() from public, anon, authenticated;
grant execute on function public.reminder_state() to service_role;

-- For the app: when the next evening reminder comes for laundry the caller may
-- see (RLS of drying_sessions applies), and whether the first one has passed.
create function public.collect_reminders(session_ids uuid[])
returns table (session_id uuid, next_at timestamptz, first_passed boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id,
         public.collect_reminder_at(d.started_at, public.collect_evenings_passed(d.started_at) + 1),
         public.collect_evenings_passed(d.started_at) >= 1
    from public.drying_sessions d
   where d.id = any (collect_reminders.session_ids)
     and d.collected_at is null;
$$;

revoke execute on function public.collect_reminders(uuid[]) from public, anon;
grant execute on function public.collect_reminders(uuid[]) to authenticated, service_role;
