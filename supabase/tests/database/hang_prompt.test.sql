-- "Pranie już wywieszone?" on the home page: the room's recent blocks, for the
-- people who see them, until the laundry is hung or the time runs out.
begin;
create extension if not exists pgtap with schema extensions;

select plan(9);

-- 212B: h0 booked (in the room for 2 days), h1 has just moved in, h2 is an admin there.
insert into public.admin_emails (email) values ('s900802@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000008a0', 's900800@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000008a1', 's900801@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000008a2', 's900802@student.pg.edu.pl');
update public.profiles set room_code = '212B' where id::text like '00000000-0000-0000-0000-0000000008a_';
update public.profiles set room_joined_at = now() - interval '2 days'
 where id in ('00000000-0000-0000-0000-0000000008a0', '00000000-0000-0000-0000-0000000008a2');
update public.settings set bookings_mode = 'on', hang_grace_minutes = 180;

-- A booking two hours ago (ended an hour ago) and the next hour after it.
create temp table t (name text primary key, d date, h smallint, at timestamptz);
grant all on t to authenticated;
insert into t
select x.name, (x.s at time zone 'Europe/Warsaw')::date, extract(hour from x.s at time zone 'Europe/Warsaw')::smallint, x.s
  from (values ('booked', date_trunc('hour', now()) - interval '2 hours'),
               ('then', date_trunc('hour', now()) - interval '1 hour')) as x(name, s);
delete from public.schedule_slots s using t where s.slot_date = t.d and s.hour = t.h and s.machine in (5, 6);
update public.bookings set status = 'failed', ended_at = now() where status in ('pending', 'active') and machine in (5, 6);
delete from public.drying_sessions where room_code = '212B';
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, created_at)
select '212B', d, h, 1, 5, 'active', '00000000-0000-0000-0000-0000000008a0', now(), now() - interval '3 hours'
  from t where name = 'booked';

create function pg_temp.blocks(who text) returns text language plpgsql as $$
declare result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(first_hour || '-' || end_hour || ' ' || machines::text || ' '
                    || (ends_at = (select at from t where name = 'booked') + interval '1 hour')
                    || ' ' || (extract(epoch from hide_at - ends_at) / 60)::int, ',')
    into result from public.my_recent_blocks();
  execute 'reset role';
  return coalesce(result, 'none');
end;
$$;
grant execute on function pg_temp.blocks(text) to authenticated;

select is(
  pg_temp.blocks('00000000-0000-0000-0000-0000000008a0'),
  (select h || '-' || (h + 1) || ' {5} true 180' from t where name = 'booked'),
  'after the block ends, until the grace time is over'
);
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000008a1'),
          (select h || '-' || (h + 1) || ' {5} true 180' from t where name = 'booked'),
          'also for a phone that joined the room after the booking was made');

-- The same room entered by hand in the next hour: one block, everyone in the room sees it.
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select d, h, 6, '212b', '212B', '212B', 'ok' from t where name = 'then';
select is(
  (select split_part(pg_temp.blocks('00000000-0000-0000-0000-0000000008a1'), ' ', 2)),
  '{5,6}', 'with the sheet''s part, the whole room sees one block over both machines'
);
delete from public.schedule_slots s using t where t.name = 'then' and s.slot_date = t.d and s.hour = t.h and s.machine = 6;

update public.settings set hang_grace_minutes = 30;
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000008a0'), 'none', 'gone once the grace time is over');
update public.settings set hang_grace_minutes = null;
select is(
  (select split_part(pg_temp.blocks('00000000-0000-0000-0000-0000000008a0'), ' ', 4)),
  '180', 'an empty grace setting means 3 hours'
);
update public.settings set hang_grace_minutes = 180;

update public.settings set bookings_mode = 'admins';
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000008a0'), 'none', 'bookings for admins only: not for residents');
select isnt(pg_temp.blocks('00000000-0000-0000-0000-0000000008a2'), 'none', 'but for the admin of the room');
update public.settings set bookings_mode = 'off';
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000008a2'), 'none', 'bookings off: nobody');
update public.settings set bookings_mode = 'on';

insert into public.drying_sessions (room_code, created_by, started_at)
values ('212B', '00000000-0000-0000-0000-0000000008a0', now());
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000008a0'), 'none', 'gone once the room has hung its laundry');

select * from finish();
rollback;
