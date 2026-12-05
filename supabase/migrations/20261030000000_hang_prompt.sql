-- "Pranie już wywieszone?" on the home page, for someone who swiped the
-- notification away: the blocks of the caller's room (the same blocks as the
-- notifications) that ended within `hang_grace_minutes` or end within the next
-- 12 hours, while the room has not hung laundry since the block began. The page
-- shows the bar from `ends_at` to `hide_at`.
create function public.my_recent_blocks()
returns table (
  slot_date date, first_hour smallint, end_hour smallint, machines smallint[],
  ends_at timestamptz, hide_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  s public.settings;
begin
  select * into s from public.settings limit 1;
  if me.room_code is null
     or not (s.bookings_mode = 'on' or (s.bookings_mode = 'admins' and me.role = 'admin')) then
    return;
  end if;
  return query
    with b as (
      select r.*,
             public.slot_start(r.slot_date, r.first_hour) as starts,
             public.slot_start(r.slot_date, r.first_hour) + make_interval(hours => r.end_hour - r.first_hour) as ends
        from public.room_blocks(((now() at time zone 'Europe/Warsaw')::date) - 1,
                                ((now() at time zone 'Europe/Warsaw')::date) + 1) r
       where r.room_code = me.room_code
    )
    select b.slot_date, b.first_hour, b.end_hour, b.machines, b.ends,
           b.ends + make_interval(mins => coalesce(s.hang_grace_minutes, 180))
      from b
     where b.ends > now() - make_interval(mins => coalesce(s.hang_grace_minutes, 180))
       and b.ends < now() + interval '12 hours'
       -- The block is the caller's to see: an entry from the sheet, or a booking
       -- made in the app since they joined the room.
       and (b.has_sheet or exists (
         select 1 from public.bookings x
          where x.id = any (b.booking_ids) and me.room_joined_at is not null and x.created_at >= me.room_joined_at
       ))
       and not exists (
         select 1 from public.drying_sessions d where d.room_code = me.room_code and d.started_at >= b.starts
       )
     order by b.ends;
end;
$$;

revoke execute on function public.my_recent_blocks() from public, anon;
grant execute on function public.my_recent_blocks() to authenticated;
