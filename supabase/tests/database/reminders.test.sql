-- Stage 3: push subscriptions, dispatch claiming, recipients.
begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

insert into public.admin_emails (email) values ('s900042@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b0', 's900040@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000b1', 's900041@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000b2', 's900042@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000b3', 's900043@student.pg.edu.pl');
-- b0 and b1 live in 300; b3 joined 300 only after the laundry was hung up.
update public.profiles set room_code = '300'
 where id in ('00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1',
              '00000000-0000-0000-0000-0000000000b3');
update public.profiles set room_joined_at = now() - interval '1 day'
 where id in ('00000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated, service_role;
with x as (
  insert into public.drying_sessions (room_code, started_at, created_by)
  values ('300', now() - interval '13 hours', '00000000-0000-0000-0000-0000000000b0')
  returning id
)
insert into ids select 'session', id from x;

-- ---------------------------------------------------------------------------
-- Push subscriptions
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b0","role":"authenticated"}';

select lives_ok(
  $$ select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/test-b0', 'p256dh-key', 'auth-key', 'Chrome') $$,
  'a real push service endpoint is accepted'
);
select throws_ok(
  $$ select public.save_push_subscription('https://evil.example.com/collect', 'k', 'a') $$,
  '22023', null, 'other hosts are refused (no SSRF through subscriptions)'
);
select throws_ok(
  $$ select public.save_push_subscription('http://fcm.googleapis.com/fcm/send/x', 'k', 'a') $$,
  '22023', null, 'plain http is refused'
);
select throws_ok(
  $$ insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
     values ('00000000-0000-0000-0000-0000000000b0', 'https://fcm.googleapis.com/x', 'k', 'a') $$,
  '42501', null, 'subscriptions cannot be inserted directly'
);
select is((select count(*)::int from public.push_subscriptions), 1, 'users see their own subscription');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.push_subscriptions), 0, 'users do not see other people''s subscriptions');
select throws_ok(
  $$ select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/test-b0', 'attacker-key', 'attacker-auth') $$,
  '22023', null, 'someone else''s endpoint cannot be taken over with other keys'
);
select is(
  (select user_id from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/test-b0'),
  null,
  'the failed takeover leaves nothing visible to the attacker'
);
select lives_ok(
  $$ select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/test-b0', 'p256dh-key', 'auth-key') $$,
  'the same browser (same keys) can be re-registered by whoever logs in on it'
);
select is(
  (select user_id from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/test-b0'),
  '00000000-0000-0000-0000-0000000000b1'::uuid,
  'the subscription moves to the current user'
);
delete from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/test-b0';
select is((select count(*)::int from public.push_subscriptions), 0, 'users can delete their own subscription');

select throws_ok($$ select * from public.reminder_state() $$, '42501', null, 'reminder helpers are not for users');
select throws_ok(
  $$ select public.claim_dispatch('reminder', (select id from ids where name = 'session'), null, 0) $$,
  '42501', null, 'users cannot claim notifications'
);
select is((select count(*)::int from public.notification_dispatches), 0, 'residents cannot read the dispatch log');

-- ---------------------------------------------------------------------------
-- As the Edge Function (service role)
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;

select is(
  (select count(*)::integer from public.reminder_state() where session_id = (select id from ids where name = 'session')),
  0,
  'a new entry is not due before its first reminder (reminder_intervals.test.sql)'
);
select is(
  (select array_agg(p.email order by p.email) from public.session_recipients((select id from ids where name = 'session')) r
     join public.profiles p on p.id = r.user_id),
  array['s900040@student.pg.edu.pl', 's900041@student.pg.edu.pl', 's900043@student.pg.edu.pl'],
  'reminders go to every phone and account of the room (26.11: also who joined later)'
);
select ok(
  (select count(*) > 0 from public.admin_recipients() where email = 's900042@student.pg.edu.pl'),
  'escalations go to admins'
);

select ok(
  (select public.claim_dispatch('reminder', (select id from ids where name = 'session'), null, 0)) is not null,
  'the first claim of a reminder succeeds'
);
select is(
  public.claim_dispatch('reminder', (select id from ids where name = 'session'), null, 0),
  null,
  'claiming the same reminder again returns null (never sent twice)'
);
select ok(
  (select public.claim_dispatch('reminder', (select id from ids where name = 'session'), null, 1)) is not null,
  'the next reminder can be claimed'
);
select is(
  (select count(*)::integer from public.notification_dispatches
    where session_id = (select id from ids where name = 'session') and kind = 'reminder'),
  2,
  'each claimed reminder is recorded once'
);

reset role;
update public.drying_sessions set collected_at = now() where id = (select id from ids where name = 'session');
with x as (
  insert into public.still_hanging_reports (session_id, reported_by, note)
  values ((select id from ids where name = 'session'), '00000000-0000-0000-0000-0000000000b3', 'wisi')
  returning id
)
insert into ids select 'report', id from x;
set local role service_role;
select is(
  (select count(*)::int from public.reminder_state() where session_id = (select id from ids where name = 'session')),
  0,
  'collected laundry gets no more reminders'
);
select is(
  (select note from public.reports_to_notify() where report_id = (select id from ids where name = 'report')),
  'wisi',
  'new reports are waiting to be sent to admins'
);
select ok(
  (select public.claim_dispatch('report', null, (select id from ids where name = 'report'), 0)) is not null,
  'a report notification can be claimed'
);
select is(
  (select count(*)::int from public.reports_to_notify() where report_id = (select id from ids where name = 'report')),
  0,
  'a notified report is not sent again'
);

reset role;
select ok(exists (select 1 from cron.job where jobname = 'reminders' and schedule = '* * * * *'),
  'reminders run every minute');

select * from finish();
rollback;
