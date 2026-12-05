-- Language of notifications (profiles.locale).
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f0', 's900080@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000f1', 's900081@student.pg.edu.pl');
update public.profiles set room_code = '300'
 where id in ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f1');
update public.profiles set room_joined_at = now() - interval '1 day'
 where id in ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f1');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, service_role;
with x as (
  insert into public.drying_sessions (room_code, started_at, created_by)
  values ('300', now() - interval '13 hours', '00000000-0000-0000-0000-0000000000f0')
  returning id
)
insert into ids select 'session', id from x;

select is(
  (select locale from public.profiles where id = '00000000-0000-0000-0000-0000000000f0'),
  'pl',
  'a new account gets Polish notifications'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f0","role":"authenticated"}';
select lives_ok($$ select public.set_locale('en') $$, 'a person chooses English');
select lives_ok($$ select public.set_locale('en') $$, 'choosing the same language again is fine');
select throws_ok($$ select public.set_locale('de') $$, '22023', null, 'only Polish and English exist');
select throws_ok(
  $$ update public.profiles set locale = 'en' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  '42501', null, 'nobody writes the language directly'
);
reset role;

select is(
  (select string_agg(locale, ',' order by locale) from public.profiles
    where id in ('00000000-0000-0000-0000-0000000000f0', '00000000-0000-0000-0000-0000000000f1')),
  'en,pl',
  'set_locale changes only the caller''s own profile'
);

set local role service_role;
select is(
  (select string_agg(p.email || ':' || r.locale, ',' order by p.email)
     from public.session_recipients((select id from ids where name = 'session')) r
     join public.profiles p on p.id = r.user_id
    where p.email like 's90008%'),
  's900080@student.pg.edu.pl:en,s900081@student.pg.edu.pl:pl',
  'reminder recipients come with their language'
);
reset role;

set local role authenticated;
select throws_ok(
  $$ select * from public.session_recipients((select id from ids where name = 'session')) $$,
  '42501', null, 'residents cannot list recipients'
);
reset role;

select * from finish();
rollback;
