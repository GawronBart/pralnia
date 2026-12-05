-- Reminders to collect laundry: the first one stays the evening of the next day
-- (collect_reminder_at, 19:30, the day starting at 06:00); the next ones come
-- after gaps in hours the admin types in (12, 3, 10: 12 h after the first, 3 h
-- after the second, 10 h after the third), the last gap repeating. A reminder
-- falling in the quiet hours waits for their end, and the next gap counts from
-- then. Admins hear about it with reminder number N. Everything is worked out
-- from the settings, not from what went out, so the times are known in advance.
-- Replaces the "one each evening" rule of 20261127000000_evening_reminders.

alter table public.settings
  -- Gaps between reminders (minutes): the last one repeats.
  add column repeat_interval_minutes integer[] not null default '{720}'
    constraint settings_repeat_interval_minutes_check check (
      cardinality(repeat_interval_minutes) between 1 and 10
      and array_position(repeat_interval_minutes, null) is null
      and 30 <= all (repeat_interval_minutes)
      and 4320 >= all (repeat_interval_minutes)
    ),
  -- With which reminder (1 = the first) admins are told.
  add column admin_escalation_reminder smallint not null default 3
    constraint settings_admin_escalation_reminder_check check (admin_escalation_reminder between 1 and 20);

grant select, update (repeat_interval_minutes, admin_escalation_reminder) on public.settings to authenticated;

alter table public.settings drop column admin_escalation_evening;

-- `t`, or the end of the quiet hours when `t` falls in them (Warsaw time; the
-- hours may wrap past midnight; equal start and end = no quiet hours).
create function public.after_quiet(t timestamptz, quiet_start time, quiet_end time)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when after_quiet.quiet_start = after_quiet.quiet_end then after_quiet.t
    when after_quiet.quiet_start < after_quiet.quiet_end then
      case when x.lt::time >= after_quiet.quiet_start and x.lt::time < after_quiet.quiet_end
           then (x.lt::date + after_quiet.quiet_end) at time zone 'Europe/Warsaw'
           else after_quiet.t end
    else
      case when x.lt::time >= after_quiet.quiet_start
             then ((x.lt::date + 1) + after_quiet.quiet_end) at time zone 'Europe/Warsaw'
           when x.lt::time < after_quiet.quiet_end
             then (x.lt::date + after_quiet.quiet_end) at time zone 'Europe/Warsaw'
           else after_quiet.t end
  end
    from (select after_quiet.t at time zone 'Europe/Warsaw' as lt) x;
$$;

-- The reminders of laundry hung up at `started_at`, as of `at_time`: the last
-- one whose time has passed (`due_k`, 0 = none yet) and the next one. Gaps are
-- real hours (12 h after 19:30 on the night the clocks change is 06:30 or 08:30).
-- Users may call it (through collect_reminders), so the work is bounded: dates
-- are clamped to what laundry can be (history is kept at most 365 days, a
-- month ahead at most) and the loop stops after 20000 reminders (a year of
-- half-hour gaps).
create function public.collect_reminder_schedule(started_at timestamptz, at_time timestamptz default now())
returns table (due_k integer, due_at timestamptz, next_k integer, next_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.settings;
  k integer := 1;
  t timestamptz;
  hung timestamptz := greatest(collect_reminder_schedule.started_at, now() - interval '366 days');
  upto timestamptz := least(collect_reminder_schedule.at_time, now() + interval '31 days');
begin
  select * into s from public.settings;
  t := public.after_quiet(public.collect_reminder_at(hung, 1), s.quiet_hours_start, s.quiet_hours_end);
  due_k := 0;
  due_at := null;
  while t <= upto and k <= 20000 loop
    due_k := k;
    due_at := t;
    t := public.after_quiet(
      t + make_interval(mins => s.repeat_interval_minutes[least(k, cardinality(s.repeat_interval_minutes))]),
      s.quiet_hours_start, s.quiet_hours_end);
    k := k + 1;
  end loop;
  next_k := k;
  next_at := t;
  return next;
end;
$$;

revoke execute on function public.after_quiet(timestamptz, time, time) from public, anon;
revoke execute on function public.collect_reminder_schedule(timestamptz, timestamptz) from public, anon;
grant execute on function public.after_quiet(timestamptz, time, time) to authenticated, service_role;
grant execute on function public.collect_reminder_schedule(timestamptz, timestamptz) to authenticated, service_role;

-- For the reminders function: hanging laundry with a reminder due, only the
-- last one (a late run sends one, not all it missed), whether it went out, and
-- whether admins are to be told.
drop function public.reminder_state();
create function public.reminder_state()
returns table (
  session_id uuid, room_code text, started_at timestamptz,
  due_reminder integer, reminded boolean, reminders_sent integer, escalate boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.room_code, d.started_at, c.due_k,
         exists (select 1 from public.notification_dispatches x
                  where x.session_id = d.id and x.kind = 'reminder' and x.seq = c.due_k),
         (select count(*)::integer from public.notification_dispatches x
           where x.session_id = d.id and x.kind = 'reminder'),
         c.due_k >= s.admin_escalation_reminder
           and not exists (select 1 from public.notification_dispatches x
                            where x.session_id = d.id and x.kind = 'escalation')
    from public.drying_sessions d
   cross join public.settings s
   cross join lateral public.collect_reminder_schedule(d.started_at) c
   where d.collected_at is null
     and c.due_k > 0;
$$;

revoke execute on function public.reminder_state() from public, anon, authenticated;
grant execute on function public.reminder_state() to service_role;

-- For the app: the next reminder of laundry the caller may see (RLS of
-- drying_sessions applies), and whether the first one has passed.
create or replace function public.collect_reminders(session_ids uuid[])
returns table (session_id uuid, next_at timestamptz, first_passed boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, c.next_at, c.due_k >= 1
    from public.drying_sessions d
   cross join lateral public.collect_reminder_schedule(d.started_at) c
   where d.id = any (collect_reminders.session_ids)
     and d.collected_at is null;
$$;

-- The evening counting goes.
drop function public.collect_evening_due(timestamptz, timestamptz);
drop function public.collect_evenings_passed(timestamptz, timestamptz);
