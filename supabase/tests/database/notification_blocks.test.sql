-- Notifications after the review of 29.10: blocks of a room's hours, who gets
-- them (bookings mode, room membership), repeats after washing, booking
-- changes at night, fewer fallback emails, nothing claimed without recipients,
-- no "Nastawiam pranie" links, rooms in the booking table.
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

-- 212B: n0 booked (in the room for 2 days), n1 lives there as long, n2 has just
-- moved in, n3 is an admin living there too.
insert into public.admin_emails (email) values ('s900603@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000006a0', 's900600@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000006a1', 's900601@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000006a2', 's900602@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000006a3', 's900603@student.pg.edu.pl');
update public.profiles set room_code = '212B'
 where id::text like '00000000-0000-0000-0000-0000000006a_';
update public.profiles set room_joined_at = now() - interval '2 days'
 where id in ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-0000000006a1',
              '00000000-0000-0000-0000-0000000006a3');
insert into public.rooms (code) values ('9002A') on conflict do nothing;
update public.settings set bookings_mode = 'on', booking_reminder_minutes = 120, after_wash_minutes = 0,
                           after_wash_repeat_minutes = 10, after_wash_max = 3;

create temp table t (name text primary key, d date, h smallint, id uuid);
grant all on t to authenticated, service_role;
-- A Wednesday ten weeks ahead, and Warsaw hours around now: the next hour and two hours ago.
insert into t (name, d) values ('day', date_trunc('week', current_date + 70)::date + 2);
insert into t (name, d, h)
select x.name, (x.s at time zone 'Europe/Warsaw')::date, extract(hour from x.s at time zone 'Europe/Warsaw')::smallint
  from (values ('next', date_trunc('hour', now()) + interval '1 hour'),
               ('past', date_trunc('hour', now()) - interval '2 hours')) as x(name, s);
delete from public.schedule_slots s using t
 where s.machine in (5, 6) and (s.slot_date = t.d) and t.name in ('day', 'next', 'past');
update public.bookings set status = 'failed', ended_at = now()
 where status in ('pending', 'active') and machine in (5, 6);

-- The day: an app booking on machine 5 at 14 and the sheet on machine 6 at 15;
-- both machines at 18 (machine 5 booked in the app, machine 6 in the sheet).
with b as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, created_at)
  select '212B', d, v.h, 1, 5, 'active', '00000000-0000-0000-0000-0000000006a0', now(), now() - interval '1 hour'
    from t, (values (14), (18)) as v(h) where t.name = 'day'
  returning id, first_hour
)
insert into t (name, id) select 'b' || first_hour, id from b;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select d, v.h, 6, '212b', '212B', '212B', 'ok' from t, (values (15), (18)) as v(h) where t.name = 'day';

-- ---------------------------------------------------------------------------
-- 5. Blocks
-- ---------------------------------------------------------------------------
set local role service_role;
select is(
  (select string_agg(first_hour || '-' || end_hour || ' ' || machines::text, ', ' order by first_hour)
     from public.room_blocks((select d from t where name = 'day'), (select d from t where name = 'day'))
    where room_code = '212B'),
  '14-16 {5,6}, 18-19 {5,6}',
  'hours in a row and machines at the same time make one block, app and sheet together'
);
select is(
  (select has_sheet and cardinality(booking_ids) = 1
     from public.room_blocks((select d from t where name = 'day'), (select d from t where name = 'day'))
    where room_code = '212B' and first_hour = 14),
  true, 'a block knows its app bookings and that the sheet has part of it'
);

-- ---------------------------------------------------------------------------
-- 1-4. Who is told
-- ---------------------------------------------------------------------------
select is(
  (select string_agg(split_part(p.email, '@', 1), ',' order by p.email)
     from public.block_recipients('212B', false, array[(select id from t where name = 'b14')]) r join public.profiles p on p.id = r.user_id),
  's900600,s900601,s900602,s900603',
  'an app booking: every phone and account of the room, also who joined after it (26.11)'
);
select is(
  (select count(*)::int from public.block_recipients('212B', true, array[(select id from t where name = 'b14')])),
  4, 'with part of the block in the sheet, everyone in the room (the sheet shows it to all)'
);
reset role;

update public.settings set bookings_mode = 'admins';
set local role service_role;
select is(
  (select string_agg(split_part(p.email, '@', 1), ',')
     from public.block_recipients('212B', true, array[(select id from t where name = 'b14')]) r join public.profiles p on p.id = r.user_id),
  's900603', 'bookings for admins only: only the admin of the room'
);
reset role;
update public.settings set bookings_mode = 'off';
set local role service_role;
select is(
  (select count(*)::int from public.block_recipients('212B', true, array[(select id from t where name = 'b14')])),
  0, 'bookings off: nobody'
);
reset role;
update public.settings set bookings_mode = 'on';

-- The person who booked moves to another room: not told any more, the room still is.
update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-0000000006a0';
set local role service_role;
select is(
  (select string_agg(split_part(p.email, '@', 1), ',' order by p.email)
     from public.block_recipients('212B', false, array[(select id from t where name = 'b14')]) r join public.profiles p on p.id = r.user_id),
  's900601,s900602,s900603', 'after a room change the old room''s booking goes to those still in it'
);
reset role;
update public.profiles set room_code = '212B' where id = '00000000-0000-0000-0000-0000000006a0';
update public.profiles set room_joined_at = now() - interval '2 days' where id = '00000000-0000-0000-0000-0000000006a0';

-- ---------------------------------------------------------------------------
-- 5. Claimed once per block, also when the block grows
-- ---------------------------------------------------------------------------
set local role service_role;
select isnt(
  public.claim_block_dispatch('block_before', '212B', (select d from t where name = 'day'), 14::smallint, 16::smallint,
                              0, true, array[(select id from t where name = 'b14')]),
  null, 'the reminder before a block is claimed'
);
select is(
  public.claim_block_dispatch('block_before', '212B', (select d from t where name = 'day'), 14::smallint, 16::smallint,
                              0, true, array[(select id from t where name = 'b14')]),
  null, 'and only once'
);
reset role;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select d, 13, 6, '212b', '212B', '212B', 'ok' from t where name = 'day';
set local role service_role;
select is(
  public.block_next_seq('block_before', '212B', (select d from t where name = 'day'), 13::smallint, 16::smallint,
                        array[(select id from t where name = 'b14')]),
  1, 'an hour added before the block: no second reminder'
);
reset role;
-- Notifications of the old kinds (one booking, one sheet entry) count too.
insert into public.notification_dispatches (kind, booking_id) values ('booking_reminder', (select id from t where name = 'b18'));
insert into public.notification_dispatches (kind, slot_key)
select 'sheet_after', '212B|' || d || '|6|18' from t where name = 'day';
set local role service_role;
select is(
  public.block_next_seq('block_before', '212B', (select d from t where name = 'day'), 18::smallint, 19::smallint,
                        array[(select id from t where name = 'b18')]),
  1, 'a reminder sent for one booking of the block counts'
);
select is(
  public.block_next_seq('block_after', '212B', (select d from t where name = 'day'), 18::smallint, 19::smallint,
                        '{}'::uuid[]),
  1, 'a push after one sheet entry of the block counts'
);
select throws_ok(
  $$ select public.claim_block_dispatch('reminder', '212B', current_date, 1::smallint, 2::smallint, 0, true, '{}') $$,
  '22023', null, 'only block kinds'
);
reset role;

-- ---------------------------------------------------------------------------
-- 1. Before a block: due within the reminder time, nothing with bookings off
-- ---------------------------------------------------------------------------
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, created_at)
select '212B', d, h, 1, 5, 'active', '00000000-0000-0000-0000-0000000006a0', now(), now() - interval '1 hour'
  from t where name = 'next';
set local role service_role;
select is(
  (select count(*)::int from public.block_reminders_due()
    where room_code = '212B' and slot_date = (select d from t where name = 'next')
      and first_hour = (select h from t where name = 'next')),
  1, 'a block starting within the reminder time is due'
);
reset role;
update public.settings set bookings_mode = 'off';
set local role service_role;
select is((select count(*)::int from public.block_reminders_due()), 0, 'with bookings off, nothing is due');
reset role;
update public.settings set bookings_mode = 'on';

-- ---------------------------------------------------------------------------
-- 6. After a block: right away, then every 10 minutes, 3 times at most
-- ---------------------------------------------------------------------------
-- A block two hours ago, ended an hour ago; the first push is due 30 minutes ago.
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, created_at)
select '212B', d, h, 1, 5, 'active', '00000000-0000-0000-0000-0000000006a0', now(), now() - interval '3 hours'
  from t where name = 'past';
update public.settings
   set after_wash_minutes = floor(extract(epoch from now() - (date_trunc('hour', now()) - interval '1 hour')) / 60) - 30;

create function pg_temp.after_seq() returns integer language sql as $$
  select seq from public.block_after_due() a, t
   where t.name = 'past' and a.room_code = '212B' and a.slot_date = t.d and a.first_hour = t.h;
$$;
create function pg_temp.claim_after(n integer, ago interval) returns void language sql as $$
  select public.claim_block_dispatch('block_after', '212B', t.d, t.h, (t.h + 1)::smallint, n, false,
                                     array(select id from public.bookings where machine = 5 and slot_date = t.d and first_hour = t.h))
    from t where t.name = 'past';
  update public.notification_dispatches set created_at = now() - ago where kind = 'block_after' and seq = n
     and room_code = '212B' and block_date = (select d from t where name = 'past');
$$;

select is(pg_temp.after_seq(), 0, 'the first "Pranie już wywieszone?" is due after the block');
select pg_temp.claim_after(0, interval '25 minutes');
select is(pg_temp.after_seq(), 1, 'then the second one, 10 minutes later');
select pg_temp.claim_after(1, interval '15 minutes');
select is(pg_temp.after_seq(), 2, 'then the third');
select pg_temp.claim_after(2, interval '5 minutes');
select is(pg_temp.after_seq(), null, 'and no more than three');

delete from public.notification_dispatches where kind = 'block_after' and room_code = '212B'
   and block_date = (select d from t where name = 'past');
insert into public.drying_sessions (room_code, created_by, started_at)
values ('212B', '00000000-0000-0000-0000-0000000006a1', now());
select is(pg_temp.after_seq(), null, 'nothing once the room has hung its laundry');
delete from public.drying_sessions where room_code = '212B' and created_by = '00000000-0000-0000-0000-0000000006a1';

-- ---------------------------------------------------------------------------
-- 7. Booking changes at night; 2. only to those who see the booking
-- ---------------------------------------------------------------------------
with b as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at,
                               created_at, ended_at)
  select '212B', d, h, 1, 6, 'deleted', '00000000-0000-0000-0000-0000000006a0', now(), now() - interval '1 hour', now()
    from t where name = 'next'
  returning id
)
insert into t (name, id) select 'changed', id from b;
set local role service_role;
select is(
  (select count(*)::int from public.booking_changes_to_notify() where booking_id = (select id from t where name = 'changed')),
  1, 'a removed booking is told'
);
select is(
  (select count(*)::int from public.booking_changes_to_notify(now() + interval '3 hours')
    where booking_id = (select id from t where name = 'changed')),
  1, 'at night too when the slot starts before the quiet hours end'
);
select is(
  (select count(*)::int from public.booking_changes_to_notify(now())
    where booking_id = (select id from t where name = 'changed')),
  0, 'a slot after the quiet hours waits for the morning'
);
select is(
  (select string_agg(split_part(p.email, '@', 1), ',' order by p.email)
     from public.booking_change_recipients((select id from t where name = 'changed')) r join public.profiles p on p.id = r.user_id),
  's900600,s900601,s900602,s900603', 'every phone and account of the room'
);
reset role;
update public.settings set bookings_mode = 'off';
set local role service_role;
select is(
  (select count(*)::int from public.booking_changes_to_notify() where booking_id = (select id from t where name = 'changed')),
  0, 'with bookings off, nothing about changes'
);
reset role;
update public.settings set bookings_mode = 'on';

-- ---------------------------------------------------------------------------
-- 9. Nothing claimed without recipients
-- ---------------------------------------------------------------------------
with b as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, ended_at)
  select '9002A', d, 20, 1, 6, 'deleted', '00000000-0000-0000-0000-0000000006a3', now(), now() from t where name = 'day'
  returning id
)
insert into t (name, id) select 'empty', id from b;
with s as (
  insert into public.drying_sessions (room_code, created_by, started_at)
  values ('9002A', '00000000-0000-0000-0000-0000000006a3', now() - interval '20 hours'),
         ('212B', '00000000-0000-0000-0000-0000000006a1', now() - interval '20 hours')
  returning id, room_code
)
insert into t (name, id) select 'session' || room_code, id from s;
set local role service_role;
select is(public.claim_booking_dispatch('booking_changed', (select id from t where name = 'empty')), null,
          'a booking change nobody can see is not claimed');
select is(
  public.claim_block_dispatch('block_before', '9002A', (select d from t where name = 'day'), 20::smallint, 21::smallint,
                              0, true, '{}'),
  null, 'a block of a room without residents is not claimed'
);
select is(public.claim_dispatch('reminder', (select id from t where name = 'session9002A'), null, 0), null,
          'a reminder to collect with nobody in the room is not claimed');
select isnt(public.claim_dispatch('reminder', (select id from t where name = 'session212B'), null, 0), null,
            'with residents it is');
reset role;

-- ---------------------------------------------------------------------------
-- 8. No emails to residents (phones have no address); a blocked phone gets nothing
-- ---------------------------------------------------------------------------
select hasnt_function('public', 'may_email_reminder', 'no fallback emails to residents');
select hasnt_column('public', 'settings', 'reminder_mail_max', 'no limit of emails per laundry any more');
select hasnt_column('public', 'settings', 'reminder_mail_gap_minutes', 'nor of emails per person');
update public.profiles set blocked_at = now() where id = '00000000-0000-0000-0000-0000000006a2';
set local role service_role;
select is(
  (select string_agg(split_part(p.email, '@', 1), ',' order by p.email)
     from public.session_recipients((select id from t where name = 'session212B')) r join public.profiles p on p.id = r.user_id),
  's900600,s900601,s900603', 'a blocked phone is not reminded'
);
reset role;

-- ---------------------------------------------------------------------------
-- 10. "Nastawiam pranie" links (removed on 29.10, back since 26.11)
-- ---------------------------------------------------------------------------
select has_column('public', 'settings', 'wash_url', 'the link to the washing machine site is back (26.11)');
select has_column('public', 'settings', 'after_wash_max', 'the repeats after washing have a setting');

-- ---------------------------------------------------------------------------
-- 11. The booking table says which room took a slot
-- ---------------------------------------------------------------------------
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
select d, v.h, 5, v.raw, v.norm, v.room, v.status, v.seg
  from t, (values (8, '212a', '212A', '212A', 'ok', '{}'::text[]),
                  (9, '103b1', '103B1', null, 'unknown', '{}'),
                  (10, '405', '405', null, 'segment', '{405A,405B}'),
                  (11, 'ss', 'SS', null, 'ignored', '{}')) as v(h, raw, norm, room, status, seg)
 where t.name = 'day';
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
select '215A', d, 12, 1, 6, 'active', '00000000-0000-0000-0000-0000000006a3', now() from t where name = 'day';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000006a1","role":"authenticated"}';
select is(
  (select string_agg(hour || ':' || coalesce(label, '-'), ',' order by hour)
     from public.booking_grid((select d from t where name = 'day'), (select d from t where name = 'day'))
    where machine = 5 and hour between 8 and 11),
  '8:212A,9:103B1,10:405,11:-', 'rooms from the sheet as written there (none for an entry without a number)'
);
select is(
  (select label from public.booking_grid((select d from t where name = 'day'), (select d from t where name = 'day'))
    where machine = 6 and hour = 12),
  '215A', 'a booking made in the app shows its room'
);
reset role;

select * from finish();
rollback;
