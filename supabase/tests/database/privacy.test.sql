-- No privacy rules any more: earlier consents stay in the profile, nobody can
-- record or change one.
begin;
create extension if not exists pgtap with schema extensions;

select plan(4);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e0', 's900070@student.pg.edu.pl');
update public.profiles set privacy_version = '2026-10-29.2', privacy_accepted_at = now()
 where id = '00000000-0000-0000-0000-0000000000e0';

select has_column('public', 'profiles', 'privacy_accepted_at', 'earlier consents are kept');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e0","role":"authenticated"}';
select throws_ok($$ select public.accept_privacy('2026-11-26') $$, '42501', null, 'nobody records a consent any more');
select throws_ok(
  $$ update public.profiles set privacy_version = null, privacy_accepted_at = null
      where id = '00000000-0000-0000-0000-0000000000e0' $$,
  '42501', null, 'nor changes one'
);
reset role;

select is(
  (select privacy_version from public.profiles where id = '00000000-0000-0000-0000-0000000000e0'),
  '2026-10-29.2', 'the stored consent stays as it was'
);

select * from finish();
rollback;
