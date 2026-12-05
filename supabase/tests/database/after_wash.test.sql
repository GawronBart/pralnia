-- After washing: time on the rack from the end of the slot, optional photos
-- (the push after a slot: notification_blocks.test.sql).
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004a0', 's900400@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000004a1', 's900401@student.pg.edu.pl');
update public.profiles set room_code = '212B' where id = '00000000-0000-0000-0000-0000000004a0';
update public.profiles set room_code = '215A' where id = '00000000-0000-0000-0000-0000000004a1';
update public.profiles set room_joined_at = now() - interval '1 day'
 where id in ('00000000-0000-0000-0000-0000000004a0', '00000000-0000-0000-0000-0000000004a1');
update public.settings set hang_grace_minutes = 180, after_wash_minutes = 60, bookings_mode = 'on';

-- One-hour slots ending on the hour: `h1` ended at the start of this hour, `h5` four hours earlier,
-- `now` is running.
create temp table t (name text primary key, d date, h smallint, at timestamptz);
grant all on t to authenticated, service_role;
insert into t (name, d, h, at)
select x.name, (x.s at time zone 'Europe/Warsaw')::date, extract(hour from x.s at time zone 'Europe/Warsaw')::smallint, x.s
  from (values ('h1', date_trunc('hour', now()) - interval '1 hour'),
               ('h5', date_trunc('hour', now()) - interval '5 hours'),
               ('now', date_trunc('hour', now()))) as x(name, s);

create function pg_temp.slot(room text, at_name text) returns void language sql as $$
  delete from public.schedule_slots s using t where t.name = at_name and s.slot_date = t.d and s.hour = t.h and s.machine = 9;
  insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
  select t.d, t.h, 9, room, room, room, 'ok' from t where t.name = at_name
  on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok',
    raw_value = excluded.raw_value, normalized_value = excluded.normalized_value;
$$;

-- ---------------------------------------------------------------------------
-- Hanging: from the end of the slot within the grace time, without a photo
-- ---------------------------------------------------------------------------
select pg_temp.slot('212B', 'h1');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004a0","role":"authenticated"}';
select lives_ok($$ select public.start_drying(null) $$, 'laundry is hung without a photo');
reset role;
select is(
  (select started_at = (select at from t where name = 'h1') + interval '1 hour' and from_slot_end and photo_path is null
     from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0'),
  true, 'hung within 3 hours after the slot ended: counted from its end'
);

delete from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0';
delete from public.schedule_slots where machine = 9 and room_code = '212B';
select pg_temp.slot('212B', 'h5');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004a0","role":"authenticated"}';
select public.start_drying();
reset role;
select is(
  (select not from_slot_end and started_at = now()
     from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0'),
  true, 'later than that: counted from the click'
);

delete from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0';
delete from public.schedule_slots where machine = 9 and room_code = '212B';
select pg_temp.slot('212B', 'now');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004a0","role":"authenticated"}';
select public.start_drying();
reset role;
select is(
  (select not from_slot_end from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0'),
  true, 'during the slot: counted from the click'
);

-- A phone that joined the room after the slot ended: still from the end of the room's slot
-- (a phone sees the room's current laundry and bookings, 26.11).
delete from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0';
delete from public.schedule_slots where machine = 9 and room_code = '212B';
select pg_temp.slot('212B', 'h1');
update public.profiles set room_joined_at = now() where id = '00000000-0000-0000-0000-0000000004a0';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004a0","role":"authenticated"}';
select public.start_drying();
reset role;
select is(
  (select not from_slot_end from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0'),
  false, 'also for a phone that joined the room after the slot'
);

-- Collecting without a photo.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004a0","role":"authenticated"}';
select lives_ok(
  format($$ select public.collect_drying(%L) $$,
         (select id from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0')),
  'laundry is collected without a photo of the rack'
);
reset role;
delete from public.drying_sessions where created_by = '00000000-0000-0000-0000-0000000004a0';
delete from public.schedule_slots where machine = 9;

select * from finish();
rollback;
