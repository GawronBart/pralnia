-- The room's coming blocks for "Ustaw budzik" and "Dodaj do kalendarza":
-- the same blocks and rules as the notifications.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

-- 212B: u0 booked (in the room for 2 days), u1 has just moved in, u2 is an admin there.
insert into public.admin_emails (email) values ('s900902@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009a0', 's900900@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000009a1', 's900901@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000009a2', 's900902@student.pg.edu.pl');
update public.profiles set room_code = '212B' where id::text like '00000000-0000-0000-0000-0000000009a_';
update public.profiles set room_joined_at = now() - interval '2 days'
 where id in ('00000000-0000-0000-0000-0000000009a0', '00000000-0000-0000-0000-0000000009a2');
update public.settings set bookings_mode = 'on';

-- In three days: an app booking on machine 5 at 14 and the sheet on machine 6 at 15 (one block);
-- an app booking alone at 18. Yesterday: a block that is over.
create temp table t (name text primary key, d date);
grant all on t to authenticated;
insert into t values ('day', current_date + 3), ('past', current_date - 1);
delete from public.schedule_slots s using t where s.slot_date = t.d and s.machine in (5, 6);
update public.bookings set status = 'failed', ended_at = now() where status in ('pending', 'active') and machine in (5, 6);
insert into public.bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at, created_at)
select '212B', d, v.h, 1, 5, 'active', '00000000-0000-0000-0000-0000000009a0'::uuid, now(), now() - interval '1 hour'
  from t, (values (14), (18)) as v(h) where t.name = 'day'
union all
select '212B', d, 10, 1, 5, 'active', '00000000-0000-0000-0000-0000000009a0'::uuid, now(), now() - interval '1 hour'
  from t where t.name = 'past';
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select d, 15, 6, '212b', '212B', '212B', 'ok' from t where name = 'day';

create function pg_temp.blocks(who text) returns text language plpgsql as $$
declare result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(first_hour || '-' || end_hour || ' ' || machines::text, ', ' order by starts_at)
    into result from public.my_upcoming_blocks();
  execute 'reset role';
  return coalesce(result, 'none');
end;
$$;
grant execute on function pg_temp.blocks(text) to authenticated;

select is(pg_temp.blocks('00000000-0000-0000-0000-0000000009a0'), '14-16 {5,6}, 18-19 {5}',
          'the coming blocks: hours in a row over machines, nothing that is over');
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000009a1'), '14-16 {5,6}, 18-19 {5}',
          'a phone that joined after the bookings sees them too');
select is(
  (select (starts_at = public.slot_start((select d from t where name = 'day'), 14::smallint))::text
          || ' ' || ((ends_at - starts_at) = interval '2 hours')::text
     from (select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a0","role":"authenticated"}', true)) c,
          lateral public.my_upcoming_blocks() b where b.first_hour = 14),
  'true true', 'starts and ends are the block''s own moments'
);

update public.settings set bookings_mode = 'admins';
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000009a0'), 'none', 'bookings for admins only: not for residents');
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000009a2'), '14-16 {5,6}, 18-19 {5}', 'but for the admin of the room');
update public.settings set bookings_mode = 'off';
select is(pg_temp.blocks('00000000-0000-0000-0000-0000000009a2'), 'none', 'bookings off: nothing');

select * from finish();
rollback;
