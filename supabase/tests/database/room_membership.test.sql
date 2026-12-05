-- Room membership: join time limits what residents see, 24 h change limit,
-- admin changes without a limit, change history.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into public.admin_emails (email) values ('s900021@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f0', 's900020@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000f1', 's900021@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000f2', 's900022@student.pg.edu.pl');

-- ---------------------------------------------------------------------------
-- Resident changes their own room
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f0","role":"authenticated"}';

select lives_ok(
  $$ update public.profiles set room_code = '101' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'first room choice works'
);
select ok(
  (select room_joined_at is not null and room_changed_at is null from public.profiles
    where id = '00000000-0000-0000-0000-0000000000f0'),
  'first choice sets the join time and does not count towards the limit'
);
select lives_ok(
  $$ update public.profiles set room_code = '112B' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'one change right after the first choice is allowed'
);
select ok(
  (select room_changed_at is not null from public.profiles where id = '00000000-0000-0000-0000-0000000000f0'),
  'that change starts the 24 h limit'
);
select throws_ok(
  $$ update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'P0001', null, 'another change within 24 h is refused'
);
select throws_ok(
  $$ update public.profiles set room_joined_at = now() - interval '1 year' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  '42501', null, 'residents cannot move their join time back'
);

reset role;
update public.profiles set room_changed_at = now() - interval '25 hours'
 where id = '00000000-0000-0000-0000-0000000000f0';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f0","role":"authenticated"}';
select lives_ok(
  $$ update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'after 24 h the room can be changed again'
);

-- ---------------------------------------------------------------------------
-- The free first choice cannot be reused by clearing the room
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
update public.profiles set room_code = '101' where id = '00000000-0000-0000-0000-0000000000f2';
update public.profiles set room_code = '112B' where id = '00000000-0000-0000-0000-0000000000f2';
select throws_ok(
  $$ update public.profiles set room_code = null where id = '00000000-0000-0000-0000-0000000000f2' $$,
  'P0001', null, 'residents cannot clear their own room'
);
reset role;
-- Even if the room ends up empty some other way (here: plain SQL, no logged-in
-- user), the next choice is not "first".
set local request.jwt.claims = '{}';
update public.profiles set room_code = null where id = '00000000-0000-0000-0000-0000000000f2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated"}';
select throws_ok(
  $$ update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-0000000000f2' $$,
  'P0001', null, 'a later choice from an empty room still respects the 24 h limit'
);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f0","role":"authenticated"}';

-- ---------------------------------------------------------------------------
-- Admin changes it without a limit
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select lives_ok(
  $$ update public.profiles set room_code = '300' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'admin can change a resident''s room right away'
);
select lives_ok(
  $$ update public.profiles set room_code = '212A' where id = '00000000-0000-0000-0000-0000000000f0' $$,
  'admin changes are not limited'
);
select is(
  (select by_admin from public.room_changes where user_id = '00000000-0000-0000-0000-0000000000f0'
    order by id desc limit 1),
  true,
  'admin changes are logged as such'
);
select is(
  (select count(*)::int from public.room_changes where user_id = '00000000-0000-0000-0000-0000000000f0'),
  5,
  'every change is in the history'
);
select is(
  (select old_room from public.room_changes where user_id = '00000000-0000-0000-0000-0000000000f0'
    order by id limit 1),
  null,
  'history records the first choice with no previous room'
);

-- ---------------------------------------------------------------------------
-- Visibility from the join time
-- ---------------------------------------------------------------------------
reset role;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
-- Joined 212A "now"; one entry from before joining, one from after.
update public.profiles set room_joined_at = now() - interval '10 minutes'
 where id = '00000000-0000-0000-0000-0000000000f0';
with x as (
  insert into public.drying_sessions (room_code, started_at) values ('212A', now() - interval '1 hour') returning id
)
insert into ids select 'before', id from x;
with x as (
  insert into public.drying_sessions (room_code, started_at) values ('212A', now() - interval '1 minute') returning id
)
insert into ids select 'after', id from x;
insert into storage.objects (bucket_id, name, owner_id) values
  ('drying-photos', '00000000-0000-0000-0000-0000000000f0/rack.jpg', '00000000-0000-0000-0000-0000000000f0');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f0","role":"authenticated"}';
select is(
  (select count(*)::int from public.drying_sessions where id = (select id from ids where name = 'before')),
  1,
  'a phone sees the room''s laundry also from before it joined (26.11)'
);
select is(
  (select count(*)::int from public.drying_sessions where id = (select id from ids where name = 'after')),
  1,
  'laundry hung up after joining is visible'
);
select lives_ok(
  $$ select public.collect_drying((select id from ids where name = 'before')) $$,
  'and can close it'
);
select lives_ok(
  $$ select public.collect_drying((select id from ids where name = 'after'), '00000000-0000-0000-0000-0000000000f0/rack.jpg') $$,
  'laundry from after joining can be closed'
);
select is((select count(*)::int from public.room_changes), 0, 'residents cannot read the change history');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select is(
  (select count(*)::int from public.drying_sessions where id = (select id from ids where name = 'before')),
  1,
  'admins see every entry'
);
select ok(
  (select count(*) > 0 from public.room_changes where user_id = '00000000-0000-0000-0000-0000000000f0'),
  'admins can read the change history'
);

reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f0';
select is(
  (select count(*)::int from public.room_changes where user_id = '00000000-0000-0000-0000-0000000000f0'),
  0,
  'deleting the account removes its room history'
);

select * from finish();
rollback;
