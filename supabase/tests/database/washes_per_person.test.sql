-- The weekly limit: washes per person x the people living in the room.
begin;
create extension if not exists pgtap with schema extensions;

select plan(27);

insert into public.admin_emails (email) values ('s900109@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 's900101@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000e2', 's900102@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000e9', 's900109@student.pg.edu.pl');

-- ---------------------------------------------------------------------------
-- People per room
-- ---------------------------------------------------------------------------
insert into public.rooms (code) values ('9911A'), ('9911B'), ('9912A1'), ('9912A2'), ('9912B1'), ('9913');
select is(
  (select string_agg(code || '=' || seats, ' ' order by code) from public.rooms where code ~ '^991[123]'),
  '9911A=1 9911B=2 9912A1=1 9912A2=1 9912B1=1 9913=2',
  'new rooms: A, A1, A2 and any letter with a digit = 1 person, B and a bare number = 2'
);
insert into public.rooms (code, seats) values ('9914B', 1);
select is((select seats from public.rooms where code = '9914B'), 1::smallint, 'a number given explicitly is kept');
select throws_ok($$ update public.rooms set seats = 3 where code = '9914B' $$, '23514', null, 'a room has 1 or 2 people');
select throws_ok($$ update public.rooms set seats = 0 where code = '9914B' $$, '23514', null, 'and never 0');
select is(
  (select count(*)::int from public.rooms where code in ('112B', '212A', '212B', '215A', '401A1', '401A2', '414A1')
     and seats <> case when code ~ 'B$' then 2 else 1 end),
  0, 'the rooms on the list before got theirs from the letter'
);

-- ---------------------------------------------------------------------------
-- The limit while booking
-- ---------------------------------------------------------------------------
update public.profiles set room_code = '9911A' where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set room_code = '9911B' where id = '00000000-0000-0000-0000-0000000000e2';
update public.settings set weekly_washes_per_person = 3, bookings_mode = 'on';

-- Monday nine weeks ahead, with nothing in that week and the next one.
create temp table t (d date);
grant select on t to authenticated, service_role;
insert into t values (date_trunc('week', current_date + 63)::date);
delete from public.schedule_slots where slot_date between (select d from t) and (select d from t) + 13;
delete from public.schedule_columns where slot_date between (select d from t) and (select d from t) + 13;
update public.bookings set status = 'failed', ended_at = now()
 where status in ('pending', 'active') and slot_date between (select d from t) and (select d from t) + 13;
insert into public.schedule_columns (slot_date, machine, first_hour, last_hour, sheet_tab)
select (select d from t) + o, m, 6, 23, 'P1' from generate_series(0, 13) as o, generate_series(1, 2) as m;

create function pg_temp.book(who text, day_offset integer, first_hour integer, hours integer, machine integer default 1)
returns text
language sql
as $$
  select (public.begin_booking(('00000000-0000-0000-0000-0000000000' || who)::uuid, (select d from t) + day_offset,
                               first_hour, hours, machine)).status;
$$;
create function pg_temp.over(left_washes integer, lim integer)
returns text
language sql
as $$
  select format('Zapis przekracza limit pokoju na tydzień od %s: zostało %s z %s prań.',
                to_char((select d from t), 'DD.MM'), left_washes, lim);
$$;

-- Room A, one person: three washes, not four.
select is(pg_temp.book('e1', 0, 8, 2), 'pending', 'room A: washes 1 and 2');
select is(pg_temp.book('e1', 6, 8, 1), 'pending', 'room A: wash 3, on Sunday');
select throws_ok($$ select pg_temp.book('e1', 3, 8, 1) $$, '22023', pg_temp.over(0, 3), 'room A: the 4th wash is refused');
select is(pg_temp.book('e1', 7, 8, 1), 'pending', 'room A: the next Monday is a new week');

-- Room B, two people: six washes, not seven.
select is(pg_temp.book('e2', 0, 10, 3), 'pending', 'room B: washes 1 to 3');
select is(pg_temp.book('e2', 1, 10, 3), 'pending', 'room B: washes 4 to 6');
select throws_ok($$ select pg_temp.book('e2', 2, 10, 1) $$, '22023', pg_temp.over(0, 6), 'room B: the 7th wash is refused');

-- Entries made by hand in the sheet count like bookings.
update public.bookings set status = 'cancelled', ended_at = now()
 where room_code in ('9911A', '9911B') and slot_date between (select d from t) and (select d from t) + 6;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select (select d from t) + 4, h, 2, '9911a', '9911A', '9911A', 'ok' from generate_series(6, 7) as h;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select (select d from t) + 4, h, 2, '9911b', '9911B', '9911B', 'ok' from generate_series(10, 14) as h;
select throws_ok($$ select pg_temp.book('e1', 0, 8, 2) $$, '22023', pg_temp.over(1, 3), 'room A: 2 from the sheet + 2 are too many');
select is(pg_temp.book('e1', 0, 8, 1), 'pending', 'room A: 2 from the sheet + 1 fit');
select throws_ok($$ select pg_temp.book('e2', 0, 10, 2) $$, '22023', pg_temp.over(1, 6), 'room B: 5 from the sheet + 2 are too many');
select is(pg_temp.book('e2', 0, 10, 1), 'pending', 'room B: 5 from the sheet + 1 fit');

-- ---------------------------------------------------------------------------
-- Only an admin changes the number of people, and it counts at once
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is(
  (select used_washes || '/' || limit_washes || ' ' || room_code from public.my_booking_quota((select d from t) + 3)),
  '3/3 9911A', 'the resident sees the room''s limit'
);
update public.rooms set seats = 2 where code = '9911A';
select is((select seats from public.rooms where code = '9911A'), 1::smallint, 'a resident cannot change the number of people');
select throws_ok($$ select public.room_wash_limit('9911B') $$, '42501', null, 'nor ask for another room''s limit');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e9","role":"authenticated"}';
update public.rooms set seats = 2 where code = '9911A';
select is((select seats from public.rooms where code = '9911A'), 2::smallint, 'an admin can');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select is(
  (select used_washes || '/' || limit_washes from public.my_booking_quota((select d from t) + 3)),
  '3/6', 'the resident''s limit is higher right away'
);
reset role;
select is(pg_temp.book('e1', 1, 18, 3), 'pending', 'and three more washes fit');
update public.rooms set seats = 1 where code = '9911A';
select throws_ok($$ select pg_temp.book('e1', 2, 18, 1) $$, '22023', pg_temp.over(0, 3),
                 'lowered again: the bookings stay, nothing more can be booked');

-- ---------------------------------------------------------------------------
-- Rooms over the limit (the admin panel) and the setting
-- ---------------------------------------------------------------------------
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select (select d from t) + 5, h, 2, x.code, x.code, x.code, 'ok'
  from (values ('9912A1', 6, 9), ('9914B', 10, 13), ('9913', 14, 20)) as x(code, a, b), generate_series(x.a, x.b) as h;
select is(
  (select string_agg(room_code || ' ' || washes || '/' || limit_washes, ', ' order by room_code)
     from public.limit_violations((select d from t), (select d from t) + 6)),
  '9912A1 4/3, 9913 7/6, 9914B 4/3',
  'each room is compared with its own limit (9911B with 5 of 6 is fine)'
);
update public.settings set weekly_washes_per_person = 2;
select is(public.room_wash_limit('9911A') || ' ' || public.room_wash_limit('9911B'), '2 4', 'the setting is the limit per person');
update public.settings set weekly_washes_per_person = null;
select is(public.room_wash_limit('9911B'), null, 'empty = no limit');
select is(pg_temp.book('e1', 2, 18, 4), 'pending', 'and bookings are not limited');

select * from finish();
rollback;
