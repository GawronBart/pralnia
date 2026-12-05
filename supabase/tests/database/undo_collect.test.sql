-- "Cofnij" after "Pranie zabrane": same room only, 15 minutes by the database clock.
begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

insert into public.rooms (code) values ('9960A'), ('9961A');
insert into public.admin_emails (email) values ('s900083@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f0', 's900080@student.pg.edu.pl'),  -- closed it
  ('00000000-0000-0000-0000-0000000000f1', 's900081@student.pg.edu.pl'),  -- roommate
  ('00000000-0000-0000-0000-0000000000f2', 's900082@student.pg.edu.pl'),  -- neighbour
  ('00000000-0000-0000-0000-0000000000f3', 's900083@student.pg.edu.pl'),  -- admin, other room
  ('00000000-0000-0000-0000-0000000000f4', 's900084@student.pg.edu.pl');  -- moved in later
update public.profiles set room_code = '9960A'
 where id in ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f1',
              '00000000-0000-0000-0000-0000000000f4');
update public.profiles set room_code = '9961A'
 where id in ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f3');
-- Roommates were in the room before the laundry went up; f4 moved in afterwards.
update public.profiles set room_joined_at = now() - interval '1 day'
 where id in ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f1');
update public.profiles set room_joined_at = now() + interval '1 minute'
 where id = '00000000-0000-0000-0000-0000000000f4';

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
with x as (
  insert into public.drying_sessions
    (room_code, created_by, started_at, collected_at, collected_by, collected_photo_path)
  values ('9960A', '00000000-0000-0000-0000-0000000000f0', now() - interval '3 hours', now() - interval '5 minutes',
          '00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f0/puste.jpg')
  returning id
)
insert into ids select 'closed', id from x;
with x as (
  insert into public.drying_sessions (room_code, created_by, started_at, collected_at, collected_by)
  values ('9960A', '00000000-0000-0000-0000-0000000000f0', now() - interval '3 hours', now() - interval '16 minutes',
          '00000000-0000-0000-0000-0000000000f0')
  returning id
)
insert into ids select 'old', id from x;
with x as (
  insert into public.drying_sessions (room_code, created_by, started_at)
  values ('9960A', '00000000-0000-0000-0000-0000000000f0', now() - interval '1 hour')
  returning id
)
insert into ids select 'hanging', id from x;
-- Closed too, but the neighbour reported it is still hanging.
with x as (
  insert into public.drying_sessions (room_code, created_by, started_at, collected_at, collected_by)
  values ('9960A', '00000000-0000-0000-0000-0000000000f0', now() - interval '2 hours', now() - interval '4 minutes',
          '00000000-0000-0000-0000-0000000000f0')
  returning id
)
insert into ids select 'reported', id from x;
insert into public.still_hanging_reports (session_id, reported_by)
select id, '00000000-0000-0000-0000-0000000000f2' from ids where name = 'reported';

set local role authenticated;

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'closed')) $$,
  'P0002', null, 'another room cannot undo'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated"}';
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'closed')) $$,
  'P0002', null, 'an admin of another room cannot undo either'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f4","role":"authenticated"}';
select is(
  (select count(*)::integer from public.drying_sessions where id = (select id from ids where name = 'closed')),
  1, 'a phone that joined the room later sees the entry too (26.11)'
);

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'old')) $$,
  '22023', null, 'after 15 minutes it cannot be undone'
);
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'hanging')) $$,
  '22023', null, 'an entry still on the rack has nothing to undo'
);
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'reported')) $$,
  '22023', 'Do tego wpisu jest zgłoszenie, decyzję podejmie opiekun suszarni',
  'an open report blocks the undo'
);
select is(
  public.undo_collect((select id from ids where name = 'closed')),
  '00000000-0000-0000-0000-0000000000f0/puste.jpg',
  'a roommate undoes it and gets the empty-spot photo to delete'
);
reset role;

select is(
  (select (collected_at is null) || ' ' || (collected_by is null) || ' ' || (collected_photo_path is null)
     from public.drying_sessions where id = (select id from ids where name = 'closed')),
  'true true true',
  'the entry hangs again, without the empty-spot photo'
);
select ok(
  (select abs(extract(epoch from started_at - (now() - interval '3 hours'))) < 1
     from public.drying_sessions where id = (select id from ids where name = 'closed')),
  'the hanging time stays, so reminders go on from the original photo'
);
select is(
  (select coalesce(r.resolution, 'open') || ' ' || (d.collected_at is not null)
     from public.still_hanging_reports r join public.drying_sessions d on d.id = r.session_id
    where r.session_id = (select id from ids where name = 'reported')),
  'open true',
  'the report stays open for the admin and the entry stays closed'
);
select is(
  (select collected_at is not null from public.drying_sessions where id = (select id from ids where name = 'old')),
  true,
  'a refused undo changes nothing'
);

set local role anon;
select throws_ok(
  $$ select public.undo_collect((select id from ids where name = 'old')) $$,
  '42501', null, 'not without logging in'
);
reset role;

select * from finish();
rollback;
