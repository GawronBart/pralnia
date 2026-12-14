-- Bookings: modes, overlaps, the limit, confirming, cancelling, permissions.
begin;
create extension if not exists pgtap with schema extensions;

select plan(44);

-- 3 washes a week per person (one wash = one machine for one hour; 215A = 1 person), any number of
-- phones. g0, g1 live in 215A, g2 in 212B, g3 is an admin.
insert into public.admin_emails (email) values ('s900093@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a0', 's900090@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000a1', 's900091@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000a2', 's900092@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000a3', 's900093@student.pg.edu.pl');
update public.profiles set room_code = '215A'
 where id in ('00000000-0000-0000-0000-0000000000a0', '00000000-0000-0000-0000-0000000000a1');
update public.profiles set room_code = '212B' where id = '00000000-0000-0000-0000-0000000000a2';
update public.settings set weekly_washes_per_person = 3,
                           booking_cancel_deadline_minutes = null, bookings_mode = 'off';

-- Wednesday eight weeks ahead (beyond the real sheet's and the e2e tests' weeks), nothing in that week yet.
create temp table t (name text primary key, d date, id uuid);
grant all on t to authenticated, service_role;
insert into t (name, d) values ('day', date_trunc('week', current_date + 56)::date + 2);
delete from public.schedule_slots where slot_date between (select d from t where name = 'day') - 2
                                                     and (select d from t where name = 'day') + 4;
delete from public.schedule_columns where slot_date between (select d from t where name = 'day') - 2
                                                       and (select d from t where name = 'day') + 4;
update public.bookings set status = 'failed', ended_at = now()
 where status in ('pending', 'active') and slot_date between (select d from t where name = 'day') - 2
                                                         and (select d from t where name = 'day') + 4;
-- What the sheet offers: machines 1, 3 and 4 that day and the next, 06:00 to 23:00;
-- machine 9 tomorrow (for the deadline test).
insert into public.schedule_columns (slot_date, machine, first_hour, last_hour, sheet_tab)
select (select d from t where name = 'day') + o, m, 6, 23, 'P'
  from generate_series(0, 1) as o, unnest(array[1, 3, 4]) as m
on conflict (slot_date, machine) do nothing;
insert into public.schedule_columns (slot_date, machine, first_hour, last_hour, sheet_tab)
values (current_date + 1, 9, 6, 23, 'P9') on conflict (slot_date, machine) do nothing;

-- ---------------------------------------------------------------------------
-- Modes
-- ---------------------------------------------------------------------------
set local role service_role;
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a0', (select d from t where name = 'day'), 10, 1, 3) $$,
  '22023', 'Zapisy są wyłączone', 'bookings are off by default'
);
reset role;
update public.settings set bookings_mode = 'admins';
set local role service_role;
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a0', (select d from t where name = 'day'), 10, 1, 3) $$,
  '22023', 'Zapisy są wyłączone', 'in "admins" mode residents cannot book'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a3', (select d from t where name = 'day'), 10, 1, 3) $$,
  '22023', 'Najpierw wybierz pokój', 'an admin can, once they have a room'
);
reset role;
update public.settings set bookings_mode = 'on';

-- ---------------------------------------------------------------------------
-- Booking
-- ---------------------------------------------------------------------------
set local role service_role;
insert into t (name, id)
select 'b1', (public.begin_booking('00000000-0000-0000-0000-0000000000a0', (select d from t where name = 'day'), 10, 2, 3)).id;
select is(
  (select status || ' ' || room_code || ' ' || first_hour || '+' || hours from public.bookings where id = (select id from t where name = 'b1')),
  'pending 215A 10+2',
  'a booking is for the room and waits for the sheet'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 11, 2, 3) $$,
  '23505', 'Ten termin jest już zajęty', 'overlapping hours on the same machine are refused'
);
select lives_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 12, 1, 3) $$,
  'the next hour on the same machine is free'
);
select lives_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 10, 2, 4) $$,
  'the same hours on another machine are free'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', current_date - 1, 10, 1, 3) $$,
  '22023', 'Ten termin już minął', 'past hours cannot be booked'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 23, 2, 3) $$,
  '22023', 'Nieprawidłowy termin', 'a booking ends by midnight'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 10, 0, 3) $$,
  '22023', 'Nieprawidłowy termin', 'at least one hour'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 10, 1, 2) $$,
  '22023', 'Nieprawidłowy termin', 'a machine the sheet does not have that day is refused'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 4, 2, 3) $$,
  '22023', 'Nieprawidłowy termin', 'hours outside the sheet''s are refused'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day') + 7, 10, 1, 3) $$,
  '22023', 'Nieprawidłowy termin', 'a day the sheet does not have yet is refused'
);
reset role;

-- Someone wrote into the sheet by hand (seen by the last sync).
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
values ((select d from t where name = 'day'), 15, 3, '414a1', '414A1', '414A1', 'ok');
set local role service_role;
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 14, 2, 3) $$,
  '23505', 'Ten termin jest już zajęty', 'hours taken in the sheet are refused'
);

-- ---------------------------------------------------------------------------
-- Limit (counted with the sheet, without counting a booking twice)
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a1', (select d from t where name = 'day'), 18, 2, 4) $$,
  '22023',
  format('Zapis przekracza limit pokoju na tydzień od %s: zostało 1 z 3 prań.',
         to_char(date_trunc('week', (select d from t where name = 'day')), 'DD.MM')),
  'another phone of the room cannot go over the room''s limit (2 pending + 2 > 3 washes)'
);
select lives_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a1', (select d from t where name = 'day'), 18, 1, 4) $$,
  'the last hour of the limit fits'
);
select is(public.room_washes('215A', date_trunc('week', (select d from t where name = 'day'))::date,
                             date_trunc('week', (select d from t where name = 'day'))::date + 6),
          3, 'pending bookings count towards the limit');

select lives_ok($$ select public.confirm_booking((select id from t where name = 'b1'), 'P2 - 2 from the DOOR') $$,
                'the function confirms after writing the sheet');
select is(
  (select status || ' ' || sheet_tab from public.bookings where id = (select id from t where name = 'b1')),
  'active P2 - 2 from the DOOR', 'the booking is active'
);
select is(
  (select string_agg(hour || ':' || room_code || ':' || status, ',' order by hour) from public.schedule_slots
    where slot_date = (select d from t where name = 'day') and machine = 3 and hour in (10, 11)),
  '10:215A:ok,11:215A:ok', 'its hours show in the schedule right away'
);
select is(public.room_washes('215A', date_trunc('week', (select d from t where name = 'day'))::date,
                             date_trunc('week', (select d from t where name = 'day'))::date + 6),
          3, 'a confirmed booking is not counted twice (sheet slots + booking)');
select throws_ok(
  $$ select public.confirm_booking((select id from t where name = 'b1'), 'P2') $$,
  'P0002', 'Nie znaleziono zapisu', 'only a pending booking can be confirmed'
);

-- Segment "414" (414A1 + 414A2): the sheet's entries for the whole segment count for no room.
insert into public.rooms (code) values ('414A2') on conflict (code) do nothing;
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a4', 's900094@student.pg.edu.pl');
update public.profiles set room_code = '414A2' where id = '00000000-0000-0000-0000-0000000000a4';
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
select (select d from t where name = 'day') + 1, h, 1, '414', '414', null, 'segment', '{414A1,414A2}'
  from generate_series(6, 9) as h;
set local role service_role;
select is(
  public.booking_limit_problem('414A2', (select d from t where name = 'day'), 3),
  null, 'a segment''s entries do not count towards a room''s limit (3 washes still fit)'
);

-- The rest is not about the limit.
reset role;
update public.settings set weekly_washes_per_person = 10;
set local role service_role;

-- ---------------------------------------------------------------------------
-- Failing and stale writes
-- ---------------------------------------------------------------------------
insert into t (name, id)
select 'b2', (public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 20, 1, 3)).id;
select lives_ok($$ select public.fail_booking((select id from t where name = 'b2'), 'Cell taken in the sheet') $$,
                'a write that did not happen fails the booking');
select is((select status from public.bookings where id = (select id from t where name = 'b2')), 'failed', 'it is failed');
select lives_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 20, 1, 3) $$,
  'and its hours are free again'
);
reset role;
update public.bookings set created_at = now() - interval '3 minutes'
 where status = 'pending' and slot_date = (select d from t where name = 'day') and first_hour = 20;
set local role service_role;
select lives_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 20, 1, 3) $$,
  'a write that never finished does not hold the hours'
);
select is(
  (select count(*)::integer from public.bookings
    where slot_date = (select d from t where name = 'day') and first_hour = 20 and status = 'failed'),
  2, 'the unfinished one was marked failed'
);

-- ---------------------------------------------------------------------------
-- Cancelling
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a2', (select id from t where name = 'b1')) $$,
  '42501', 'Ten zapis może odwołać tylko telefon, z którego go zrobiono.', 'another room cannot cancel it'
);
select throws_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a1', (select id from t where name = 'b1')) $$,
  '42501', 'Ten zapis może odwołać tylko telefon, z którego go zrobiono.',
  'nor another phone of the same room: only the phone that made it'
);
select lives_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a3', (select id from t where name = 'b1')) $$,
  'an admin can delete any booking'
);
-- Tomorrow evening on a machine of its own, with a deadline of a week.
insert into t (name, id)
select 'b3', (public.begin_booking('00000000-0000-0000-0000-0000000000a2', current_date + 1, 22, 1, 9)).id;
select public.confirm_booking((select id from t where name = 'b3'), 'P9');
reset role;
update public.settings set booking_cancel_deadline_minutes = 10080;
set local role service_role;
select throws_like(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a2', (select id from t where name = 'b3')) $$,
  'Wypisać się można było do %', 'after the deadline the room cannot cancel'
);
select lives_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a3', (select id from t where name = 'b3')) $$,
  'the deadline does not apply to admins'
);
select public.finish_cancel_booking('00000000-0000-0000-0000-0000000000a3', (select id from t where name = 'b3'));
select is((select status from public.bookings where id = (select id from t where name = 'b3')), 'deleted',
          'an admin''s removal is recorded as deleted');
reset role;
update public.settings set booking_cancel_deadline_minutes = null;
set local role service_role;
select lives_ok(
  $$ select public.finish_cancel_booking('00000000-0000-0000-0000-0000000000a0', (select id from t where name = 'b1')) $$,
  'the function records the cancellation'
);
select is(
  (select status || ' ' || (ended_by = '00000000-0000-0000-0000-0000000000a0') from public.bookings where id = (select id from t where name = 'b1')),
  'cancelled true', 'the booking is cancelled by that person'
);
select is(
  (select count(*)::integer from public.schedule_slots
    where slot_date = (select d from t where name = 'day') and machine = 3 and hour in (10, 11)),
  0, 'its hours are free in the schedule'
);
select throws_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000000a0', (select id from t where name = 'b1')) $$,
  '22023', 'Ten zapis nie jest aktywny', 'a cancelled booking cannot be cancelled again'
);
reset role;

-- ---------------------------------------------------------------------------
-- What residents can do themselves
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is(
  (select string_agg(distinct room_code, ',') from public.bookings),
  '212B', 'residents see only their room''s bookings'
);
select throws_ok(
  $$ select public.begin_booking('00000000-0000-0000-0000-0000000000a2', (select d from t where name = 'day'), 8, 1, 3) $$,
  '42501', null, 'residents cannot create bookings without the sheet (only the function can)'
);
select throws_ok(
  $$ update public.bookings set status = 'cancelled' $$,
  '42501', null, 'nor change them'
);
select is(
  (select used_washes || '/' || limit_washes || ' ' || room_code
     from public.my_booking_quota((select d from t where name = 'day'))),
  '4/20 212B', 'the quota shows the room''s planned washes and limit'
);
select ok(
  (select bool_and(mine) from public.booking_grid((select d from t where name = 'day'), (select d from t where name = 'day'))
    where machine = 4 and hour in (10, 11)),
  'pending and active hours show as taken, the own room''s as mine'
);
select is(
  (select mine from public.booking_grid((select d from t where name = 'day'), (select d from t where name = 'day'))
    where machine = 3 and hour = 15),
  false, 'hours taken by other rooms show as not mine'
);
reset role;

select * from finish();
rollback;
