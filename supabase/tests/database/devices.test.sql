-- Phones join with a working link from the dormitory's group and a room; admins
-- log in by email; a blocked phone has no access; old PG accounts keep working.
begin;
create extension if not exists pgtap with schema extensions;

select plan(50);

insert into public.admin_emails (email) values ('s900950@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000950', 's900950@student.pg.edu.pl'),  -- admin
  ('00000000-0000-0000-0000-000000000951', 's900951@student.pg.edu.pl');  -- an old PG account
insert into public.rooms (code) values ('9950A') on conflict do nothing;
update public.rooms set active = true where code = '9950A';
insert into public.room_aliases (normalized_raw, room_code) values ('9950A1', '9950A');

create temp table inv (name text primary key, id uuid, token text);
grant all on inv to anon, authenticated;
with x as (insert into public.invites (created_by) values (null) returning id, token) insert into inv select 'week', id, token from x;
with x as (insert into public.invites (disabled_at) values (now()) returning id, token) insert into inv select 'off', id, token from x;
with x as (insert into public.invites (expires_at) values (now() - interval '1 minute') returning id, token) insert into inv select 'late', id, token from x;
with x as (insert into public.invites (max_uses, uses) values (1, 1) returning id, token) insert into inv select 'once', id, token from x;

create function pg_temp.phone(id uuid, invite text, room text) returns void language sql as $$
  insert into auth.users (id, is_anonymous, raw_user_meta_data)
  values ($1, true, jsonb_build_object('invite', $2, 'room', $3));
$$;
create function pg_temp.hook(invite text, room text) returns text language sql as $$
  select coalesce(
    public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object(
      'is_anonymous', true, 'user_metadata', jsonb_build_object('invite', $1, 'room', $2)))) -> 'error' ->> 'message',
    'ok');
$$;

-- ---------------------------------------------------------------------------
-- A new phone: only with a working link and an active room
-- ---------------------------------------------------------------------------
select is(pg_temp.hook(null, '9950A'), 'Potrzebny jest link z grupy akademika.', 'the hook: no link, no phone');
select is(pg_temp.hook('AAAAAAAAAAAAAAAAAAAAAA', '9950A'), 'Potrzebny jest link z grupy akademika.', 'nor with a made-up link');
select is(pg_temp.hook((select token from inv where name = 'week'), 'ZZZ'), 'Potrzebny jest link z grupy akademika.',
          'nor with a room that is not on the list');
select is(pg_temp.hook((select token from inv where name = 'off'), '9950A'), 'Potrzebny jest link z grupy akademika.',
          'nor with a link turned off');
select is(pg_temp.hook((select token from inv where name = 'week'), '9950A'), 'ok', 'a working link and a room: yes');

select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000960', null, '9950A') $$,
                 '42501', 'Potrzebny jest link z grupy akademika.', 'no account without a link, even past the hook');
select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000961', (select token from inv where name = 'off'), '9950A') $$,
                 '42501', null, 'nor with a link turned off');
select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000962', (select token from inv where name = 'late'), '9950A') $$,
                 '42501', null, 'nor with an expired link');
select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000963', (select token from inv where name = 'once'), '9950A') $$,
                 '42501', null, 'nor with a link used up');
select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000964', (select token from inv where name = 'week'), 'ZZZ') $$,
                 '42501', null, 'nor into a room that is not on the list');

select pg_temp.phone('00000000-0000-0000-0000-000000000970', (select token from inv where name = 'week'), '9950A');
select pg_temp.phone('00000000-0000-0000-0000-000000000971', (select token from inv where name = 'week'), '9950A');
select is(
  (select room_code || ' ' || (invite_id = (select id from inv where name = 'week')) || ' ' || (email is null)
     from public.profiles where id = '00000000-0000-0000-0000-000000000970'),
  '9950A true true', 'with the link: a phone in its room, without an email'
);
select is((select uses from public.invites where id = (select id from inv where name = 'week')), 2, 'each phone uses the link once');
select is(
  (select raw_user_meta_data ->> 'invite' from auth.users where id = '00000000-0000-0000-0000-000000000970'),
  null, 'the link''s token is not kept with the account'
);
select is(
  (select count(*)::int from public.room_changes where user_id = '00000000-0000-0000-0000-000000000970' and old_room is null),
  1, 'the room is its first choice'
);
select ok(
  (select device_no from public.profiles where id = '00000000-0000-0000-0000-000000000971')
    > (select device_no from public.profiles where id = '00000000-0000-0000-0000-000000000970'),
  'phones get numbers for the admin panel'
);
select throws_ok(
  $$ insert into public.profiles (id, email) values ('00000000-0000-0000-0000-000000000950', null) $$,
  null, null, 'an account is a phone from a link or has an email'
);

-- ---------------------------------------------------------------------------
-- Email logins: admins only
-- ---------------------------------------------------------------------------
select is(
  public.hook_before_user_created('{"user":{"email":"s900952@student.pg.edu.pl"}}') -> 'error' ->> 'message',
  'Logowanie jest tylko dla opiekunów suszarni.', 'no new email account for a resident'
);
select is(public.hook_before_user_created('{"user":{"email":"s900950@student.pg.edu.pl"}}'), '{}'::jsonb,
          'an admin''s address may sign up');
select ok(public.is_admin_email('S900950@student.pg.edu.pl') and not public.is_admin_email('s900951@student.pg.edu.pl'),
          'the login page asks before sending a code');

-- ---------------------------------------------------------------------------
-- Access: phones, admins and old PG accounts that are not blocked
-- ---------------------------------------------------------------------------
create function pg_temp.as_user(who text, query text) returns text language plpgsql as $$
declare result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute query into result;
  execute 'reset role';
  return result;
end;
$$;
grant execute on function pg_temp.as_user(text, text) to authenticated;

select is(pg_temp.as_user('00000000-0000-0000-0000-000000000970', 'select public.current_user_access_status()'), 'ok',
          'a phone has access');
select isnt((select last_seen_at from public.profiles where id = '00000000-0000-0000-0000-000000000970'), null,
            'and its last activity is noted');
select is(pg_temp.as_user('00000000-0000-0000-0000-000000000951', 'select public.current_user_access_status()'), 'ok',
          'an old PG account keeps working');
select is(public.hook_custom_access_token('{"user_id":"00000000-0000-0000-0000-000000000970","claims":{"a":1}}') -> 'claims',
          '{"a":1}'::jsonb, 'a phone gets its token');

select throws_ok(
  $$ select pg_temp.as_user('00000000-0000-0000-0000-000000000970', 'select public.block_device(''00000000-0000-0000-0000-000000000971'')') $$,
  '42501', 'Tylko dla admina', 'a phone cannot block another'
);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-000000000971', 'https://fcm.googleapis.com/fcm/send/test-971', 'p', 'a');
select pg_temp.as_user('00000000-0000-0000-0000-000000000950', 'select public.block_device(''00000000-0000-0000-0000-000000000971'')');
select is(pg_temp.as_user('00000000-0000-0000-0000-000000000971', 'select public.current_user_access_status()'), 'blocked',
          'an admin blocks a phone');
select is(pg_temp.as_user('00000000-0000-0000-0000-000000000971', 'select count(*) from public.rooms'), '0',
          'a blocked phone reads nothing');
select throws_ok(
  $$ select pg_temp.as_user('00000000-0000-0000-0000-000000000971', 'select (public.my_booking_quota(current_date)).room_code') $$,
  '42501', 'Brak dostępu', 'and calls nothing'
);
select is(public.hook_custom_access_token('{"user_id":"00000000-0000-0000-0000-000000000971","claims":{}}') -> 'error' ->> 'http_code',
          '403', 'its token is not refreshed');
select is((select count(*)::int from public.push_subscriptions where user_id = '00000000-0000-0000-0000-000000000971'), 0,
          'and its push subscriptions are gone');
select throws_ok(
  $$ select pg_temp.as_user('00000000-0000-0000-0000-000000000950', 'select public.block_device(''00000000-0000-0000-0000-000000000950'')') $$,
  '22023', 'Konta admina nie można zablokować.', 'an admin account cannot be blocked'
);
select pg_temp.as_user('00000000-0000-0000-0000-000000000950', 'select public.unblock_device(''00000000-0000-0000-0000-000000000971'')');
select is(pg_temp.as_user('00000000-0000-0000-0000-000000000971', 'select public.current_user_access_status()'), 'ok',
          'and unblocks it');

-- ---------------------------------------------------------------------------
-- Rooms to choose from, with the sheet's names
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is((select count(*)::int from public.room_choices('AAAAAAAAAAAAAAAAAAAAAA')), 0,
          'without a working link no list of rooms');
select is((select array_to_string(aliases, ',') from public.room_choices((select token from inv where name = 'week')) where code = '9950A'),
          '9950A1', 'with the link: the rooms and their names in the sheet');
reset role;
select ok(pg_temp.as_user('00000000-0000-0000-0000-000000000970', 'select count(*) > 0 from public.room_choices()')::boolean,
          'a phone sees the list to change its room');

-- ---------------------------------------------------------------------------
-- Links with no end date (a printed QR code) and up to 730 days
-- ---------------------------------------------------------------------------
create function pg_temp.new_link(args text) returns text language sql as $$
  select pg_temp.as_user('00000000-0000-0000-0000-000000000950',
                         format('select i.token from public.create_invite(%s) i', $1));
$$;
create function pg_temp.choices(token text) returns boolean language plpgsql as $$
declare result boolean;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) > 0 into result from public.room_choices($1);
  reset role;
  return result;
end;
$$;
grant execute on function pg_temp.choices(text) to anon;

insert into inv (name, token) values
  ('forever', pg_temp.new_link('no_expiry => true')),
  ('730', pg_temp.new_link('days => 730')),
  ('default', pg_temp.new_link('')),
  ('forever once', pg_temp.new_link('no_expiry => true, max_uses => 1'));
update inv set id = i.id from public.invites i where i.token = inv.token;

select is((select expires_at from public.invites where id = (select id from inv where name = 'forever')), null,
          'a link with no end date has none');
select is(pg_temp.hook((select token from inv where name = 'forever'), '9950A'), 'ok', 'it lets a phone through the hook');
select ok(pg_temp.choices((select token from inv where name = 'forever')), 'it shows the rooms');
select lives_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000980', (select token from inv where name = 'forever'), '9950A') $$,
                'a phone joins with it');
select is((select uses from public.invites where id = (select id from inv where name = 'forever')), 1, 'and it is counted');

select pg_temp.as_user('00000000-0000-0000-0000-000000000950',
                       format('select public.disable_invite(%L)', (select id from inv where name = 'forever')));
select is(pg_temp.hook((select token from inv where name = 'forever'), '9950A'), 'Potrzebny jest link z grupy akademika.',
          'turned off, a link with no end date stops working');
select ok(not pg_temp.choices((select token from inv where name = 'forever')), 'it shows no rooms');
select throws_ok($$ select pg_temp.phone('00000000-0000-0000-0000-000000000981', (select token from inv where name = 'forever'), '9950A') $$,
                 '42501', null, 'and no phone joins with it, even past the hook');

select pg_temp.phone('00000000-0000-0000-0000-000000000982', (select token from inv where name = 'forever once'), '9950A');
select is(pg_temp.hook((select token from inv where name = 'forever once'), '9950A'), 'Potrzebny jest link z grupy akademika.',
          'with no end date the limit of phones still counts');

select is((select expires_at from public.invites where id = (select id from inv where name = '730')),
          now() + interval '730 days', 'a link for 730 days');
select is((select expires_at from public.invites where id = (select id from inv where name = 'default')),
          now() + interval '7 days', 'nothing given: 7 days');
select throws_ok($$ select pg_temp.new_link('days => 731') $$, '22023', 'Link może być ważny od 1 do 730 dni.', 'not for 731');
select throws_ok($$ select pg_temp.new_link('days => 0') $$, '22023', 'Link może być ważny od 1 do 730 dni.', 'nor for 0');
select throws_ok($$ select pg_temp.new_link('days => null') $$, '22023', 'Link może być ważny od 1 do 730 dni.',
                 'empty days alone do not make a link with no end date');
select throws_ok(
  $$ select pg_temp.as_user('00000000-0000-0000-0000-000000000970', 'select (public.create_invite(no_expiry => true)).token') $$,
  '42501', 'Tylko dla admina', 'a phone makes no links'
);
select ok(not has_function_privilege('anon', 'public.create_invite(integer, integer, boolean)', 'execute'),
          'nor does anyone without an account');

select * from finish();
rollback;
