-- A room's entries made by hand in the sheet: shown like bookings (without the
-- app's own ones). Reminders: notification_blocks.test.sql.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a0', 's900300@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000003a1', 's900301@student.pg.edu.pl');
update public.profiles set room_code = '212B'
 where id in ('00000000-0000-0000-0000-0000000003a0', '00000000-0000-0000-0000-0000000003a1');
update public.settings set bookings_mode = 'on', booking_reminder_minutes = 1440;

create temp table t (name text primary key, d date, h smallint);
grant all on t to service_role, authenticated;
insert into t (name, d) values ('day', date_trunc('week', current_date + 49)::date + 2);
-- Tomorrow at this hour starts within the next 1440 minutes.
insert into t (name, d, h) values (
  'soon', (now() at time zone 'Europe/Warsaw')::date + 1, extract(hour from now() at time zone 'Europe/Warsaw')::smallint
);

-- 212B by hand: machine 3 at 10, 11, 12, machine 4 at 15; a segment entry for
-- 212A/212B at 18; another room at 10 on machine 4. The app booked 212B at 12.
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
select (select d from t where name = 'day'), v.hour, v.machine, v.raw, upper(v.raw), v.room, v.status, v.segment
  from (values (10, 3, '212b', '212B', 'ok', '{}'::text[]),
               (11, 3, '212b', '212B', 'ok', '{}'),
               (12, 3, '212b', '212B', 'ok', '{}'),
               (15, 4, '212b', '212B', 'ok', '{}'),
               (18, 3, '212', null, 'segment', '{212A,212B}'),
               (10, 4, '212a', '212A', 'ok', '{}')) as v(hour, machine, raw, room, status, segment);
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
values ('212B', (select d from t where name = 'day'), 12, 1, 3, 'active', '00000000-0000-0000-0000-0000000003a0', now());

-- ---------------------------------------------------------------------------
-- Entries
-- ---------------------------------------------------------------------------
select is(
  (select string_agg(machine || '@' || first_hour || 'x' || hours, ',' order by first_hour, machine)
     from public.sheet_entries((select d from t where name = 'day'), (select d from t where name = 'day'))
    where room_code = '212B'),
  '3@10x2,4@15x1',
  'consecutive hours make one entry, the app booking and the segment entry are left out'
);
select is(
  (select count(*)::int from public.sheet_entries((select d from t where name = 'day'), (select d from t where name = 'day'))
    where room_code = '212A'),
  1, 'every room gets its own entries'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a1","role":"authenticated"}';
select is(
  (select string_agg(machine || '@' || first_hour || 'x' || hours, ',' order by first_hour, machine)
     from public.my_sheet_entries((select d from t where name = 'day'))
    where slot_date = (select d from t where name = 'day')),
  '3@10x2,4@15x1',
  'a resident sees their room''s entries, whoever made them'
);
select throws_ok(
  $$ select * from public.sheet_entries(current_date, current_date) $$,
  '42501', null, 'residents cannot read other rooms'' entries directly'
);
select throws_ok(
  $$ select * from public.block_reminders_due() $$,
  '42501', null, 'nor the reminder list'
);
reset role;

-- The app booking ends (cancelled): its hour counts as the sheet's again.
update public.bookings set status = 'cancelled', ended_at = now()
 where room_code = '212B' and slot_date = (select d from t where name = 'day');
select is(
  (select string_agg(machine || '@' || first_hour || 'x' || hours, ',' order by first_hour, machine)
     from public.sheet_entries((select d from t where name = 'day'), (select d from t where name = 'day'))
    where room_code = '212B'),
  '3@10x3,4@15x1',
  'once the app booking is gone, the hour joins the entry'
);

select * from finish();
rollback;
