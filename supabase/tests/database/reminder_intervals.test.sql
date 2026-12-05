-- Reminders to collect laundry: the first the evening of the next day (19:30,
-- before 06:00 counts to the day before), then after the gaps from the settings
-- (the last repeating); one falling in the quiet hours waits for their end and
-- the next gap counts from then; admins with reminder number N; Warsaw time.
begin;
create extension if not exists pgtap with schema extensions;

select plan(45);

update public.settings set collect_reminder_time = '19:30', day_boundary_time = '06:00',
  quiet_hours_start = '23:00', quiet_hours_end = '07:00',
  repeat_interval_minutes = '{720,180,600}', admin_escalation_reminder = 3;

create function pg_temp.first(hung text) returns text language sql as $$
  select to_char(public.collect_reminder_at(hung::timestamptz, 1) at time zone 'Europe/Warsaw', 'YYYY-MM-DD HH24:MI');
$$;

-- The first `n` reminder times of laundry hung up at `hung` ("DD.MM HH:MI, ...").
create function pg_temp.times(hung text, n integer) returns text language plpgsql as $$
declare
  t timestamptz := hung::timestamptz;
  list text[] := '{}';
begin
  for i in 1..n loop
    select next_at into t from public.collect_reminder_schedule(hung::timestamptz, t);
    list := list || to_char(t at time zone 'Europe/Warsaw', 'DD.MM HH24:MI');
  end loop;
  return array_to_string(list, ', ');
end;
$$;

create function pg_temp.warsaw(t timestamptz) returns text language sql as $$
  select to_char(t at time zone 'Europe/Warsaw', 'DD.MM HH24:MI');
$$;

-- ---------------------------------------------------------------------------
-- The first reminder: the evening of the next day
-- ---------------------------------------------------------------------------
select is(pg_temp.first('2026-11-30 08:00 Europe/Warsaw'), '2026-12-01 19:30', 'hung Monday 8:00: Tuesday 19:30');
select is(pg_temp.first('2026-11-30 22:00 Europe/Warsaw'), '2026-12-01 19:30', 'hung Monday 22:00: Tuesday 19:30');
select is(pg_temp.first('2026-11-30 23:59 Europe/Warsaw'), '2026-12-01 19:30', 'hung Monday 23:59: Tuesday 19:30');
select is(pg_temp.first('2026-12-01 01:00 Europe/Warsaw'), '2026-12-01 19:30',
          'hung in the night after Monday (01:00): still Tuesday 19:30, not Wednesday');
select is(pg_temp.first('2026-11-30 05:59 Europe/Warsaw'), '2026-11-30 19:30', 'hung Monday 05:59 counts to Sunday: Monday 19:30');
select is(pg_temp.first('2026-11-30 06:00 Europe/Warsaw'), '2026-12-01 19:30', 'hung Monday 06:00 counts to Monday: Tuesday 19:30');
select is(public.collect_reminder_at('2026-03-28 10:00 Europe/Warsaw', 1), '2026-03-29 17:30+00'::timestamptz,
          'the first day of summer time: 19:30 = 17:30 UTC');
select is(public.collect_reminder_at('2026-10-24 10:00 Europe/Warsaw', 1), '2026-10-25 18:30+00'::timestamptz,
          'the first day of winter time: 19:30 = 18:30 UTC');

update public.settings set collect_reminder_time = '18:00', day_boundary_time = '05:00';
select is(pg_temp.first('2026-11-30 05:30 Europe/Warsaw'), '2026-12-01 18:00', 'with the day starting at 05:00, 05:30 counts to Monday');
update public.settings set collect_reminder_time = '19:30', day_boundary_time = '06:00';

-- ---------------------------------------------------------------------------
-- The gaps: 12, 3, 10
-- ---------------------------------------------------------------------------
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 4),
          '01.12 19:30, 02.12 07:30, 02.12 10:30, 02.12 20:30',
          '12, 3, 10: 12 h after the first, 3 h after the second, 10 h after the third');
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 7),
          '01.12 19:30, 02.12 07:30, 02.12 10:30, 02.12 20:30, 03.12 07:00, 03.12 17:00, 04.12 07:00',
          'then the last gap repeats; 06:30 and 03:00 fall in the quiet hours and wait for 07:00, the next gap counts from 07:00');

update public.settings set quiet_hours_start = '00:00', quiet_hours_end = '00:00';
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 6),
          '01.12 19:30, 02.12 07:30, 02.12 10:30, 02.12 20:30, 03.12 06:30, 03.12 16:30',
          'without quiet hours nothing moves');
update public.settings set repeat_interval_minutes = '{90}';
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 3), '01.12 19:30, 01.12 21:00, 01.12 22:30', 'half hours: every 1,5 h');
update public.settings set quiet_hours_start = '23:00', quiet_hours_end = '07:00';
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 4), '01.12 19:30, 01.12 21:00, 01.12 22:30, 02.12 07:00',
          '00:00 falls in the quiet hours: 07:00, not several in the morning');
update public.settings set repeat_interval_minutes = '{720,180,600}';

-- The first one falls in the quiet hours too.
update public.settings set collect_reminder_time = '23:30';
select is(pg_temp.times('2026-11-30 08:00 Europe/Warsaw', 2), '02.12 07:00, 02.12 19:00',
          'a first reminder at 23:30 waits for 07:00, then 12 h from 07:00');
update public.settings set collect_reminder_time = '19:30';

-- The change of time: gaps are real hours, quiet hours on the local clock.
update public.settings set repeat_interval_minutes = '{720}', quiet_hours_start = '00:00', quiet_hours_end = '00:00';
select is(pg_temp.times('2026-10-23 10:00 Europe/Warsaw', 3), '24.10 19:30, 25.10 06:30, 25.10 18:30',
          'the night the clocks go back: 12 h after 19:30 is 06:30');
select is(pg_temp.times('2026-03-27 10:00 Europe/Warsaw', 3), '28.03 19:30, 29.03 08:30, 29.03 20:30',
          'the night the clocks go forward: 12 h after 19:30 is 08:30');
update public.settings set quiet_hours_start = '23:00', quiet_hours_end = '07:00';
select is(pg_temp.times('2026-10-23 10:00 Europe/Warsaw', 3), '24.10 19:30, 25.10 07:00, 25.10 19:00',
          'with quiet hours 06:30 waits for 07:00 local time');
select is(pg_temp.times('2026-03-28 10:00 Europe/Warsaw', 2), '29.03 19:30, 30.03 07:30',
          'the first evening of summer time is 19:30 too');
update public.settings set repeat_interval_minutes = '{720,180,600}';

-- The quiet hours themselves.
select is(pg_temp.warsaw(public.after_quiet('2026-12-01 23:30 Europe/Warsaw', '23:00', '07:00')), '02.12 07:00', '23:30: the next morning');
select is(pg_temp.warsaw(public.after_quiet('2026-12-02 06:59 Europe/Warsaw', '23:00', '07:00')), '02.12 07:00', '06:59: the same morning');
select is(pg_temp.warsaw(public.after_quiet('2026-12-02 07:00 Europe/Warsaw', '23:00', '07:00')), '02.12 07:00', '07:00 stays');
select is(pg_temp.warsaw(public.after_quiet('2026-12-01 22:59 Europe/Warsaw', '23:00', '07:00')), '01.12 22:59', '22:59 stays');
select is(pg_temp.warsaw(public.after_quiet('2026-12-02 03:00 Europe/Warsaw', '01:00', '05:00')), '02.12 05:00',
          'quiet hours not crossing midnight');
select is(pg_temp.warsaw(public.after_quiet('2026-12-02 03:00 Europe/Warsaw', '00:00', '00:00')), '02.12 03:00',
          'equal start and end: no quiet hours');

-- Which one is due: only the last one whose time has passed.
select is((select due_k || ' ' || pg_temp.warsaw(due_at) || ' ' || next_k || ' ' || pg_temp.warsaw(next_at)
             from public.collect_reminder_schedule('2026-11-30 08:00 Europe/Warsaw', '2026-12-02 12:00 Europe/Warsaw')),
          '3 02.12 10:30 4 02.12 20:30', 'at 12:00 the third is due (not the first and second again), the fourth at 20:30');
select is((select due_k || ' ' || next_k from public.collect_reminder_schedule('2026-11-30 08:00 Europe/Warsaw', '2026-12-01 19:29 Europe/Warsaw')),
          '0 1', 'none before the first');
select is((select due_k from public.collect_reminder_schedule('2026-11-30 08:00 Europe/Warsaw', '2026-12-01 19:30 Europe/Warsaw')),
          1, 'the first at 19:30');

-- Users can call it: the work stays bounded whatever the dates.
update public.settings set repeat_interval_minutes = '{30}', quiet_hours_start = '00:00', quiet_hours_end = '00:00';
select ok((select next_k <= 20001 from public.collect_reminder_schedule('1900-01-01', 'infinity')),
          'dates far in the past and the future do not make the loop run on');
update public.settings set repeat_interval_minutes = '{720,180,600}', quiet_hours_start = '23:00', quiet_hours_end = '07:00';

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
select throws_ok($$ update public.settings set repeat_interval_minutes = '{}' $$, '23514', null, 'at least one gap');
select throws_ok($$ update public.settings set repeat_interval_minutes = '{20}' $$, '23514', null, 'a gap of at least half an hour');
select throws_ok($$ update public.settings set repeat_interval_minutes = '{4350}' $$, '23514', null, 'a gap of at most 72 h');
select throws_ok($$ update public.settings set repeat_interval_minutes = '{60,60,60,60,60,60,60,60,60,60,60}' $$, '23514', null,
                 'at most 10 gaps');
select throws_ok($$ update public.settings set admin_escalation_reminder = 21 $$, '23514', null, 'admins by the twentieth reminder');
select throws_ok($$ update public.settings set day_boundary_time = '13:00' $$, '23514', null, 'the day starts by 12:00');
select hasnt_column('public', 'settings', 'admin_escalation_evening', 'no "admins on evening N" any more');
select hasnt_function('public', 'collect_evening_due', 'no evening counting');
select hasnt_function('public', 'collect_evenings_passed', 'no evening counting');

-- ---------------------------------------------------------------------------
-- What the reminders function gets now (the first reminder set to just now)
-- ---------------------------------------------------------------------------
update public.settings set collect_reminder_time = ((now() at time zone 'Europe/Warsaw') - interval '1 minute')::time(0),
                           day_boundary_time = '00:00', quiet_hours_start = '00:00', quiet_hours_end = '00:00',
                           repeat_interval_minutes = '{60}';
insert into public.rooms (code) values ('9960A') on conflict do nothing;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000009600', 's996000@student.pg.edu.pl');
update public.profiles set room_code = '9960A' where id = '00000000-0000-0000-0000-000000009600';
create temp table t (name text primary key, id uuid);
grant all on t to service_role;
with x as (
  insert into public.drying_sessions (room_code, created_by, started_at, collected_at) values
    ('9960A', '00000000-0000-0000-0000-000000009600', now() - interval '1 day', null),
    ('9960A', '00000000-0000-0000-0000-000000009600', now() - interval '2 days', null),
    ('9960A', '00000000-0000-0000-0000-000000009600', now() - interval '2 days', now() - interval '20 hours')
  returning id, started_at, collected_at
)
insert into t select case when collected_at is not null then 'collected'
                          when started_at < now() - interval '36 hours' then 'late' else 'one' end, id from x;

set local role service_role;
select is(
  (select due_reminder || ' ' || reminded || ' ' || escalate from public.reminder_state() where session_id = (select id from t where name = 'one')),
  '1 false false', 'hung yesterday: the first is due, no admins yet'
);
-- Hung two days ago, every hour since yesterday's first: 25 have passed.
select is(
  (select count(*)::integer || ' ' || max(due_reminder) || ' ' || bool_and(escalate) from public.reminder_state()
    where session_id = (select id from t where name = 'late')),
  '1 25 true', 'a late run gets one reminder, the last one due (25), and admins are told (from reminder 3)'
);
select is((select count(*)::integer from public.reminder_state() where session_id = (select id from t where name = 'collected')), 0,
          'laundry collected between reminders gets nothing more');
select isnt(public.claim_dispatch('reminder', (select id from t where name = 'late'), null, 25), null, 'the reminder is claimed');
select is(public.claim_dispatch('reminder', (select id from t where name = 'late'), null, 25), null, 'and not a second time');
select is((select reminded::text from public.reminder_state() where session_id = (select id from t where name = 'late')), 'true',
          'the function sees it went out');
reset role;

select is(
  (select next_at from public.collect_reminders(array[(select id from t where name = 'one')])),
  (select next_at from public.collect_reminder_schedule((select started_at from public.drying_sessions where id = (select id from t where name = 'one')))),
  'the app shows the next reminder from the same schedule'
);

select * from finish();
rollback;
