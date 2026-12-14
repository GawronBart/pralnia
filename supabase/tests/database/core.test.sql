-- Stage 1 database rules: domain restriction, profiles, admin role, RLS.
begin;
create extension if not exists pgtap with schema extensions;

select plan(43);

-- ---------------------------------------------------------------------------
-- Domain rule
-- ---------------------------------------------------------------------------
select ok(public.is_allowed_email('s123456@student.pg.edu.pl'), 'student address allowed');
select ok(public.is_allowed_email('S123456@Student.PG.edu.pl'), 'case-insensitive');
select ok(not public.is_allowed_email('s123456@gmail.com'), 'gmail rejected');
select ok(not public.is_allowed_email('s1@student.pg.edu.pl.evil.com'), 'suffix trick rejected');
select ok(not public.is_allowed_email('s1@pg.edu.pl'), 'staff domain rejected');
select ok(not public.is_allowed_email(null), 'null rejected');
select ok(not public.is_allowed_email('ktos@student.pg.edu.pl'), 'non s-number student address rejected');
select ok(not public.is_allowed_email('jan.kowalski@student.pg.edu.pl'), 'name.surname address rejected');
select ok(not public.is_allowed_email('s@student.pg.edu.pl'), 's without digits rejected');
select ok(not public.is_allowed_email('s12a34@student.pg.edu.pl'), 'letters inside the number rejected');

select is(
  public.hook_before_user_created('{"user":{"email":"ktos@gmail.com"}}'::jsonb) -> 'error' ->> 'http_code',
  '403',
  'hook rejects other domains with 403'
);
select is(
  public.hook_before_user_created('{"user":{"email":"ktos@student.pg.edu.pl"}}'::jsonb) -> 'error' ->> 'http_code',
  '403',
  'hook rejects student-domain addresses without the s-number format'
);
select is(
  public.hook_before_user_created('{"user":{"email":"s123456@student.pg.edu.pl"}}'::jsonb) -> 'error' ->> 'message',
  'Logowanie jest tylko dla opiekunów suszarni.',
  'hook: a new email account only for admins (residents join with the group link)'
);

select throws_ok(
  $$ insert into auth.users (id, email) values (gen_random_uuid(), 'ktos@gmail.com') $$,
  '23514',
  null,
  'creating an auth user outside the domain fails even without the hook'
);
select throws_ok(
  $$ insert into auth.users (id, email) values (gen_random_uuid(), 'ktos@student.pg.edu.pl') $$,
  '23514',
  null,
  'creating an auth user without the s-number format fails even without the hook'
);

-- ---------------------------------------------------------------------------
-- Profiles and admin role
-- ---------------------------------------------------------------------------
-- Own admin so the test does not depend on accounts that exist locally.
insert into public.admin_emails (email) values ('s900001@student.pg.edu.pl');
-- RLS only lets accounts that are not blocked read anything.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 's111111@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-00000000000b', 'S222222@Student.PG.edu.pl'),
  ('00000000-0000-0000-0000-00000000000c', 's900001@student.pg.edu.pl');

select is(
  (select index_no from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
  '111111',
  'index number extracted from address'
);
select is(
  (select email from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  's222222@student.pg.edu.pl',
  'email stored lowercase'
);
select is(
  (select index_no from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  '222222',
  'index number extracted from an uppercase address'
);
select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-00000000000c'),
  'admin',
  'listed admin email gets admin role on signup'
);
select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
  'resident',
  'others are residents'
);

select ok(
  exists (select 1 from public.admin_emails where email = 's210523@student.pg.edu.pl'),
  'real admin address is set by migration'
);

select throws_ok(
  $$ insert into public.admin_emails (email) values ('ktos@student.pg.edu.pl') $$,
  '23514',
  null,
  'admin emails must use the s-number format too'
);

insert into public.admin_emails (email) values ('s222222@student.pg.edu.pl');
select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  'admin',
  'adding an admin email promotes an existing user'
);
delete from public.admin_emails where email = 's222222@student.pg.edu.pl';
select is(
  (select role::text from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  'resident',
  'removing an admin email demotes the user'
);

select throws_ok(
  $$ update auth.users set email = 's111111@gmail.com' where id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514',
  null,
  'email change to another domain is rejected'
);

update public.rooms set active = false where code = '300';

-- ---------------------------------------------------------------------------
-- RLS as a resident
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select is((select count(*)::int from public.profiles), 1, 'resident sees only own profile');
select is(
  (select count(*)::int from public.rooms where code = '300'),
  0,
  'resident does not see inactive rooms'
);
select ok((select count(*) > 0 from public.settings), 'resident can read settings');

update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-00000000000a';
select is(
  (select room_code from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
  '215A',
  'resident can set own room'
);
select throws_ok(
  $$ update public.profiles set room_code = '300' where id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514',
  null,
  'resident cannot pick an inactive room'
);
select throws_ok(
  $$ update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501',
  null,
  'resident cannot change own role'
);

update public.profiles set room_code = '101' where id = '00000000-0000-0000-0000-00000000000b';
reset role;
select is(
  (select room_code from public.profiles where id = '00000000-0000-0000-0000-00000000000b'),
  null,
  'resident cannot change another user''s room'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select throws_ok(
  $$ insert into public.rooms (code) values ('999') $$,
  '42501',
  null,
  'resident cannot add rooms'
);
select is((select count(*)::int from public.admin_emails), 0, 'resident cannot see admin emails');

update public.settings set weekly_washes_per_person = 10;
reset role;
select isnt((select weekly_washes_per_person from public.settings), 10, 'resident cannot change settings');

-- ---------------------------------------------------------------------------
-- RLS as an admin
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}';

select is(
  (select count(*)::int from public.profiles where id in (
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-00000000000b',
    '00000000-0000-0000-0000-00000000000c'
  )),
  3,
  'admin sees other users'' profiles'
);
select lives_ok($$ insert into public.rooms (code) values ('999') $$, 'admin can add rooms');
select throws_ok(
  $$ insert into public.rooms (code) values ('999a') $$,
  '23514',
  null,
  'non-normalized room codes are rejected'
);
select lives_ok(
  $$ insert into public.rooms (code) values ('999A1'), ('999B2') $$,
  'letter+digit room codes are accepted'
);
select throws_ok(
  $$ insert into public.rooms (code) values ('999A12') $$,
  '23514',
  null,
  'two digits after the letter are rejected'
);
select throws_ok(
  $$ insert into public.rooms (code) values ('999AB') $$,
  '23514',
  null,
  'two letters are rejected'
);
update public.settings set weekly_washes_per_person = 4;
select is((select weekly_washes_per_person from public.settings), 4, 'admin can change settings');

-- ---------------------------------------------------------------------------
-- Anonymous
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$ select * from public.rooms $$, '42501', null, 'anon cannot read rooms');

reset role;
select * from finish();
rollback;
