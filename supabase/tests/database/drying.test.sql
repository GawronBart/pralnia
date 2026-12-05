-- Stage 2: drying sessions, reports, slot linking, RLS, retention helpers.
begin;
create extension if not exists pgtap with schema extensions;

select plan(35);

-- ---------------------------------------------------------------------------
-- Fixtures: two roommates in 215A, a neighbour in 101, an admin
-- ---------------------------------------------------------------------------
insert into public.admin_emails (email) values ('s900013@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d0', 's900010@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000d1', 's900011@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000d2', 's900012@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000d3', 's900013@student.pg.edu.pl');
update public.profiles set room_code = '215A'
 where id in ('00000000-0000-0000-0000-0000000000d0', '00000000-0000-0000-0000-0000000000d1');
update public.profiles set room_code = '101' where id = '00000000-0000-0000-0000-0000000000d2';

insert into storage.objects (bucket_id, name, owner_id) values
  ('drying-photos', '00000000-0000-0000-0000-0000000000d0/a.jpg', '00000000-0000-0000-0000-0000000000d0'),
  ('drying-photos', '00000000-0000-0000-0000-0000000000d2/b.jpg', '00000000-0000-0000-0000-0000000000d2'),
  ('drying-photos', '00000000-0000-0000-0000-0000000000d1/rack.jpg', '00000000-0000-0000-0000-0000000000d1');

-- One slot for 215A that started an hour ago, one from two days ago.
delete from public.schedule_slots;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status) values
  (((now() - interval '1 hour') at time zone 'Europe/Warsaw')::date,
   extract(hour from (now() - interval '1 hour') at time zone 'Europe/Warsaw')::smallint,
   4, '215 a', '215A', '215A', 'ok'),
  (((now() - interval '2 days') at time zone 'Europe/Warsaw')::date, 10, 3, '215A', '215A', '215A', 'ok');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

-- ---------------------------------------------------------------------------
-- Hanging laundry
-- ---------------------------------------------------------------------------
-- No backdating to the end of a slot here (after_wash.test.sql covers it): the room
-- may have a slot that just ended in the local schedule.
update public.settings set hang_grace_minutes = null;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d0","role":"authenticated"}';

select throws_ok(
  $$ select public.start_drying('00000000-0000-0000-0000-0000000000d2/b.jpg') $$,
  '22023', null, 'cannot start with someone else''s photo'
);
select throws_ok(
  $$ select public.start_drying('00000000-0000-0000-0000-0000000000d0/missing.jpg') $$,
  '22023', null, 'cannot start with a photo that was never uploaded'
);
insert into ids values ('s', public.start_drying('00000000-0000-0000-0000-0000000000d0/a.jpg'));
select ok((select id from ids where name = 's') is not null, 'start_drying returns the new entry');
select ok(
  (select abs(extract(epoch from started_at - now())) < 5 from public.drying_sessions
    where id = (select id from ids where name = 's')),
  'start time comes from the database clock'
);
-- Checked as the database: residents do not read the schedule table directly.
reset role;
select is(
  (select sl.machine from public.drying_sessions d join public.schedule_slots sl on sl.id = d.slot_id
    where d.id = (select id from ids where name = 's')),
  4::smallint,
  'entry is linked to the latest slot of the room in the last 24 h'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d0","role":"authenticated"}';
select throws_ok(
  $$ insert into public.drying_sessions (room_code) values ('215A') $$,
  '42501', null, 'residents cannot insert entries directly'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name, owner_id)
     values ('drying-photos', '00000000-0000-0000-0000-0000000000d1/x.jpg', '00000000-0000-0000-0000-0000000000d0') $$,
  '42501', null, 'uploads into another user''s folder are refused'
);

-- Roommate sees it, neighbour does not.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is(
  (select count(*)::int from public.drying_sessions where id = (select id from ids where name = 's')),
  1,
  'roommate sees the room''s entry'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}';
select is(
  (select count(*)::int from public.drying_sessions where id = (select id from ids where name = 's')),
  0,
  'other rooms do not see the entry'
);
select is(
  (select count(*)::int from public.rack_overview() where id = (select id from ids where name = 's')),
  1,
  'everyone sees it on the rack overview (room and times only)'
);
select throws_ok(
  $$ select public.report_still_hanging((select id from ids where name = 's')) $$,
  '22023', null, 'entries still on the rack cannot be reported'
);

-- ---------------------------------------------------------------------------
-- Collecting
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.collect_drying((select id from ids where name = 's')) $$,
  'P0002', null, 'other rooms cannot close the entry'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select throws_ok(
  $$ select public.collect_drying((select id from ids where name = 's'), '00000000-0000-0000-0000-0000000000d1/other.jpg') $$,
  '22023', 'Nieznane zdjęcie', 'a photo of the rack must be an uploaded photo of this account'
);
select lives_ok(
  $$ select public.collect_drying((select id from ids where name = 's'), '00000000-0000-0000-0000-0000000000d1/rack.jpg') $$,
  'a roommate can close the entry with a photo of the rack (the photo is optional)'
);
select throws_ok(
  $$ select public.collect_drying((select id from ids where name = 's')) $$,
  '22023', null, 'a closed entry cannot be closed again'
);

-- ---------------------------------------------------------------------------
-- "Still hanging" reports
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d2","role":"authenticated"}';
insert into ids values ('r', public.report_still_hanging((select id from ids where name = 's'), '  dalej wisi  '));
select is(
  (select note from public.still_hanging_reports where id = (select id from ids where name = 'r')),
  'dalej wisi',
  'any resident can report a closed entry'
);
select throws_ok(
  $$ select public.report_still_hanging((select id from ids where name = 's')) $$,
  '23505', null, 'the same person cannot report the same entry twice'
);
select is((select count(*)::int from public.still_hanging_reports), 1, 'reporters see their own report');
select throws_ok(
  $$ select public.resolve_still_hanging((select id from ids where name = 'r'), 'reopened') $$,
  '42501', null, 'residents cannot resolve reports'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((select count(*)::int from public.still_hanging_reports), 0, 'other residents do not see reports');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d3","role":"authenticated"}';
select is(
  (select count(*)::int from public.still_hanging_reports where id = (select id from ids where name = 'r')),
  1,
  'admin sees other people''s reports'
);
select lives_ok(
  $$ select public.resolve_still_hanging((select id from ids where name = 'r'), 'reopened') $$,
  'admin can put the entry back on the rack'
);
select ok(
  (select collected_at is null and collected_by is null from public.drying_sessions
    where id = (select id from ids where name = 's')),
  'reopened entry is active again'
);
select is(
  (select resolution from public.still_hanging_reports where id = (select id from ids where name = 'r')),
  'reopened',
  'report is marked as resolved'
);

-- ---------------------------------------------------------------------------
-- Revoked access and retention helpers
-- ---------------------------------------------------------------------------
reset role;
update public.profiles set blocked_at = now() where email = 's900011@student.pg.edu.pl';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
select is((select count(*)::int from public.drying_sessions), 0, 'a removed tester reads no entries');
select is((select count(*)::int from public.profiles), 0, 'a removed tester cannot even read their profile');
select throws_ok(
  $$ select public.collect_drying((select id from ids where name = 's')) $$,
  '42501', null, 'a removed tester cannot act'
);
select throws_ok(
  $$ select * from public.photos_due_for_purge() $$,
  '42501', null, 'retention helpers are not callable by users'
);

reset role;
select is(
  (select count(*)::int from public.photos_due_for_purge() as p where p like '00000000-0000-0000-0000-0000000000d0/%'),
  0,
  'fresh photos are not due for purge'
);
update storage.objects set created_at = now() - interval '8 days'
 where name = '00000000-0000-0000-0000-0000000000d0/a.jpg';
select is(
  (select count(*)::int from public.photos_due_for_purge() as p where p = '00000000-0000-0000-0000-0000000000d0/a.jpg'),
  1,
  'photos older than the retention period are due for purge'
);

delete from auth.users where id = '00000000-0000-0000-0000-0000000000d0';
select is(
  (select photo_path from public.drying_sessions where id = (select id from ids where name = 's')),
  null,
  'deleting an account forgets the paths of their photos'
);

-- ---------------------------------------------------------------------------
-- Segment slots ("9930" in the sheet = 9930A1 + 9930A2), one entry per slot
-- ---------------------------------------------------------------------------
insert into public.rooms (code) values ('9930A1'), ('9930A2');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d4', 's900014@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000d5', 's900015@student.pg.edu.pl');
update public.profiles set room_code = '9930A1' where id = '00000000-0000-0000-0000-0000000000d4';
update public.profiles set room_code = '9930A2' where id = '00000000-0000-0000-0000-0000000000d5';
insert into storage.objects (bucket_id, name, owner_id) values
  ('drying-photos', '00000000-0000-0000-0000-0000000000d4/a.jpg', '00000000-0000-0000-0000-0000000000d4'),
  ('drying-photos', '00000000-0000-0000-0000-0000000000d4/b.jpg', '00000000-0000-0000-0000-0000000000d4'),
  ('drying-photos', '00000000-0000-0000-0000-0000000000d5/a.jpg', '00000000-0000-0000-0000-0000000000d5');
-- Segment slot an hour ago (machine 1), own slot of 9930A2 two hours ago (machine 2).
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms) values
  (((now() - interval '1 hour') at time zone 'Europe/Warsaw')::date,
   extract(hour from (now() - interval '1 hour') at time zone 'Europe/Warsaw')::smallint,
   1, '9930', '9930', null, 'segment', array['9930A1', '9930A2']),
  (((now() - interval '2 hours') at time zone 'Europe/Warsaw')::date,
   extract(hour from (now() - interval '2 hours') at time zone 'Europe/Warsaw')::smallint,
   2, '9930a2', '9930A2', '9930A2', 'ok', '{}');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d5","role":"authenticated"}';
insert into ids values ('own', public.start_drying('00000000-0000-0000-0000-0000000000d5/a.jpg'));
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d4","role":"authenticated"}';
insert into ids values ('seg', public.start_drying('00000000-0000-0000-0000-0000000000d4/a.jpg'));
insert into ids values ('none', public.start_drying('00000000-0000-0000-0000-0000000000d4/b.jpg'));
reset role;

select is(
  (select sl.machine from public.drying_sessions d join public.schedule_slots sl on sl.id = d.slot_id
    where d.id = (select id from ids where name = 'own')),
  2::smallint,
  'the room''s own slot wins over a newer segment slot'
);
select is(
  (select sl.machine from public.drying_sessions d join public.schedule_slots sl on sl.id = d.slot_id
    where d.id = (select id from ids where name = 'seg')),
  1::smallint,
  'without an own slot the entry is linked to a slot of the room''s segment'
);
select is(
  (select slot_id from public.drying_sessions where id = (select id from ids where name = 'none')),
  null,
  'a slot already linked to an entry is not linked again'
);
select throws_ok(
  $$ update public.drying_sessions set slot_id = (select slot_id from public.drying_sessions
       where id = (select id from ids where name = 'seg'))
      where id = (select id from ids where name = 'none') $$,
  '23505', null, 'the database allows one entry per slot'
);

select * from finish();
rollback;
