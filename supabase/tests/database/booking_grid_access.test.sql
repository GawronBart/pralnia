-- The booking table only for people who may use bookings, and only from today on;
-- the schedule itself only for admins.
begin;
create extension if not exists pgtap with schema extensions;

select plan(7);

insert into public.admin_emails (email) values ('s900701@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a0', 's900700@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000007a1', 's900701@student.pg.edu.pl');
update public.profiles set room_code = '212B' where id::text like '00000000-0000-0000-0000-0000000007a_';

create temp table t (name text primary key, d date);
grant all on t to authenticated;
insert into t values ('day', date_trunc('week', current_date + 77)::date + 2), ('past', current_date - 3);
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select d, 20, 5, '212a', '212A', '212A', 'ok' from t
on conflict (slot_date, hour, machine) do update set room_code = '212A', status = 'ok', normalized_value = '212A';

create function pg_temp.grid(who text, day text) returns text language plpgsql as $$
declare result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(coalesce(label, '-'), ',') into result
    from public.booking_grid((select d from t where name = day), (select d from t where name = day))
   where hour = 20 and machine = 5;
  execute 'reset role';
  return coalesce(result, 'none');
end;
$$;
grant execute on function pg_temp.grid(text, text) to authenticated;

update public.settings set bookings_mode = 'admins';
select is(pg_temp.grid('00000000-0000-0000-0000-0000000007a0', 'day'), 'none',
          'bookings for admins only: a resident gets no table, so no rooms either');
select is(pg_temp.grid('00000000-0000-0000-0000-0000000007a1', 'day'), '212A',
          'the admin sees the table with the rooms');

update public.settings set bookings_mode = 'off';
select is(pg_temp.grid('00000000-0000-0000-0000-0000000007a1', 'day'), 'none', 'bookings off: nobody');

update public.settings set bookings_mode = 'on';
select is(pg_temp.grid('00000000-0000-0000-0000-0000000007a0', 'day'), '212A', 'bookings for everyone: residents too');
select is(pg_temp.grid('00000000-0000-0000-0000-0000000007a0', 'past'), 'none', 'never days that have passed');

create function pg_temp.slots(who text) returns integer language plpgsql as $$
declare result integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into result from public.schedule_slots where slot_date in (select d from t);
  execute 'reset role';
  return result;
end;
$$;
grant execute on function pg_temp.slots(text) to authenticated;
select is(pg_temp.slots('00000000-0000-0000-0000-0000000007a0'), 0, 'residents cannot read the schedule table directly');
select is(pg_temp.slots('00000000-0000-0000-0000-0000000007a1'), 2, 'admins can');

select * from finish();
rollback;
