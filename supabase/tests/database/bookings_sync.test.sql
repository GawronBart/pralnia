-- Bookings and the sheet sync: what the sheet offers, comparing live bookings
-- with the sheet, booking notifications.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000001a0', 's900100@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000001a1', 's900101@student.pg.edu.pl');
update public.profiles set room_code = '212B'
 where id in ('00000000-0000-0000-0000-0000000001a0', '00000000-0000-0000-0000-0000000001a1');

create temp table t (name text primary key, d date, id uuid);
grant all on t to service_role;
insert into t (name, d) values ('day', date_trunc('week', current_date + 42)::date + 1);

-- ---------------------------------------------------------------------------
-- apply_schedule stores what can be booked
-- ---------------------------------------------------------------------------
select lives_ok(
  format($$ select public.apply_schedule('[]'::jsonb, '[]'::jsonb, array['%1$s'::date],
           jsonb_build_array(
             jsonb_build_object('slot_date', '%1$s', 'machine', 3, 'first_hour', 6, 'last_hour', 23, 'sheet_tab', 'P2'),
             jsonb_build_object('slot_date', '%1$s', 'machine', 4, 'first_hour', 6, 'last_hour', 23, 'sheet_tab', 'P2')),
           null) $$, (select d from t where name = 'day')),
  'the sync stores the days, machines and hours of the sheet'
);
select is(
  (select string_agg(machine || ':' || first_hour || '-' || last_hour, ',' order by machine)
     from public.schedule_columns where slot_date = (select d from t where name = 'day')),
  '3:6-23,4:6-23', 'one row per day and machine'
);
select lives_ok(
  format($$ select public.apply_schedule('[]'::jsonb, '[]'::jsonb, array['%1$s'::date],
           jsonb_build_array(jsonb_build_object('slot_date', '%1$s', 'machine', 3, 'first_hour', 8, 'last_hour', 20, 'sheet_tab', 'P2')),
           null) $$, (select d from t where name = 'day')),
  'a later sync replaces the day'
);
select is(
  (select string_agg(machine || ':' || first_hour || '-' || last_hour, ',' order by machine)
     from public.schedule_columns where slot_date = (select d from t where name = 'day')),
  '3:8-20', 'a machine gone from the sheet is gone from the bookable list'
);
select lives_ok(
  $$ select public.apply_schedule('[]'::jsonb, '[]'::jsonb, array[]::date[]) $$,
  'the old three-argument call of the function still works'
);

-- ---------------------------------------------------------------------------
-- reconcile_bookings
-- ---------------------------------------------------------------------------
-- Bookings other runs left behind (e2e) are not part of this count: end them here (rolled back).
update public.bookings set status = 'failed', ended_at = now() where status in ('pending', 'active');
-- Three bookings written 20 minutes ago (hours 10, 12, 14), one just now (16) and one 2 minutes ago (18).
with x as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
  values ('212B', (select d from t where name = 'day'), 10, 1, 3, 'active', '00000000-0000-0000-0000-0000000001a0', now() - interval '20 minutes'),
         ('212B', (select d from t where name = 'day'), 12, 1, 3, 'active', '00000000-0000-0000-0000-0000000001a0', now() - interval '20 minutes'),
         ('212B', (select d from t where name = 'day'), 14, 1, 3, 'active', '00000000-0000-0000-0000-0000000001a0', now() - interval '20 minutes'),
         ('212B', (select d from t where name = 'day'), 16, 1, 3, 'active', '00000000-0000-0000-0000-0000000001a0', now()),
         ('212B', (select d from t where name = 'day'), 18, 1, 3, 'active', '00000000-0000-0000-0000-0000000001a0', now() - interval '2 minutes')
  returning id, 'h' || first_hour as name
)
insert into t (name, id) select name, id from x;
-- The sheet now: 10 still ours, 12 another room typed in, 14, 16 and 18 empty.
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
values ((select d from t where name = 'day'), 10, 3, '212b', '212B', '212B', 'ok'),
       ((select d from t where name = 'day'), 12, 3, '414a1', '414A1', '414A1', 'ok');

select is(public.reconcile_bookings(now()), 3, 'three bookings no longer match the sheet');
select is(
  (select string_agg(name || ':' || b.status, ',' order by name) from public.bookings b join t on t.id = b.id),
  'h10:active,h12:conflict,h14:removed_in_sheet,h16:active,h18:removed_in_sheet',
  'kept / changed by hand / removed by hand; one confirmed less than a minute before the read waits'
);
select is(
  (select detail from public.bookings where id = (select id from t where name = 'h12')),
  'W arkuszu: 414a1', 'the admin sees what is in the sheet instead'
);
select is(public.reconcile_bookings(now()), 0, 'ended bookings are not compared again');

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
update public.settings set bookings_mode = 'on';
set local role service_role;
select is(
  (select string_agg(status, ',' order by status) from public.booking_changes_to_notify()
    where booking_id in (select id from t)),
  'conflict,removed_in_sheet,removed_in_sheet', 'the room is told about bookings the sheet ended'
);
select isnt(public.claim_booking_dispatch('booking_changed', (select id from t where name = 'h12')), null,
            'a notification is claimed once');
select is(public.claim_booking_dispatch('booking_changed', (select id from t where name = 'h12')), null,
          'and not twice');
select is(
  (select count(*)::integer from public.booking_changes_to_notify() where booking_id = (select id from t where name = 'h12')),
  0, 'a claimed change is not offered again'
);
reset role;

select throws_ok(
  $$ insert into public.notification_dispatches (kind, session_id, seq)
     values ('booking_changed', (select id from public.drying_sessions limit 1), 0) $$,
  '23514', null, 'a booking notification needs a booking'
);

-- History retention (90 days): old bookings go, recent ones stay.
with x as (
  insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, ended_at)
  values ('212B', current_date - 120, 10, 1, 5, 'cancelled', '00000000-0000-0000-0000-0000000001a0', now() - interval '120 days'),
         ('212B', current_date - 30, 10, 1, 5, 'cancelled', '00000000-0000-0000-0000-0000000001a0', now() - interval '30 days')
  returning id, 'old' || (slot_date < current_date - 90)::text as name
)
insert into t (name, id) select name, id from x;
update public.settings set session_retention_days = 90;
select cmp_ok(public.purge_old_sessions(), '>=', 1, 'the purge deletes bookings past the retention');
select is(
  (select string_agg(t.name, ',' order by t.name) from t join public.bookings b on b.id = t.id where t.name like 'old%'),
  'oldfalse', 'a 120-day-old booking is gone, a 30-day-old one stays'
);

select * from finish();
rollback;
