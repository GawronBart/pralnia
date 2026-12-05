-- Bookings of a room: every phone in the room sees them; only the phone that made
-- a booking (or an admin) cancels it (26.11).
begin;
create extension if not exists pgtap with schema extensions;

select plan(7);

insert into public.admin_emails (email) values ('s900113@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002a0', 's900110@student.pg.edu.pl'), -- in 215A for a week
  ('00000000-0000-0000-0000-0000000002a1', 's900111@student.pg.edu.pl'), -- has just picked 215A
  ('00000000-0000-0000-0000-0000000002a3', 's900113@student.pg.edu.pl'); -- admin
update public.profiles set room_code = '215A'
 where id in ('00000000-0000-0000-0000-0000000002a0', '00000000-0000-0000-0000-0000000002a1');
update public.profiles set room_joined_at = now() - interval '7 days' where id = '00000000-0000-0000-0000-0000000002a0';

-- A booking of 215A made yesterday, before s900111 joined.
create temp table t (id uuid);
grant all on t to authenticated, service_role;
with x as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, created_at, confirmed_at)
  values ('215A', current_date + 60, 10, 1, 6, 'active', '00000000-0000-0000-0000-0000000002a0',
          now() - interval '1 day', now() - interval '1 day')
  returning id
)
insert into t select id from x;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002a1","role":"authenticated"}';
select is((select count(*)::integer from public.bookings where id = (select id from t)), 1,
          'a phone that has just joined the room sees its bookings');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002a0","role":"authenticated"}';
select is((select count(*)::integer from public.bookings where id = (select id from t)), 1,
          'a roommate from before sees them');
reset role;

set local role service_role;
select throws_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000002a1', (select id from t)) $$,
  '42501', 'Ten zapis może odwołać tylko telefon, z którego go zrobiono.', 'but cannot cancel another phone''s booking'
);
select throws_ok(
  $$ select public.finish_cancel_booking('00000000-0000-0000-0000-0000000002a1', (select id from t)) $$,
  '42501', 'Ten zapis może odwołać tylko telefon, z którego go zrobiono.', 'not even past the function''s check'
);
select lives_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000002a0', (select id from t)) $$,
  'the phone that made it can cancel'
);
select lives_ok(
  $$ select public.check_cancel_booking('00000000-0000-0000-0000-0000000002a3', (select id from t)) $$,
  'an admin can remove any booking'
);
select lives_ok(
  $$ select public.finish_cancel_booking('00000000-0000-0000-0000-0000000002a0', (select id from t)) $$,
  'and the cancellation is recorded'
);
reset role;

select * from finish();
rollback;
