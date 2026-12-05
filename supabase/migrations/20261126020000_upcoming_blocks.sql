-- Alarm and calendar on the home page and after a booking: the caller's room's
-- coming blocks (the same blocks as the notifications: hours in a row, any
-- machines, from the app and the sheet) for the next 9 weeks (as far as the sheet and the
-- booking screen go), by the same rules
-- as the notifications (bookings mode; an app booking only for those in the room
-- since before it was made, the sheet's entries for the whole room).
create function public.my_upcoming_blocks()
returns table (
  slot_date date, first_hour smallint, end_hour smallint, machines smallint[],
  starts_at timestamptz, ends_at timestamptz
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
        from public.room_blocks((now() at time zone 'Europe/Warsaw')::date,
                                ((now() at time zone 'Europe/Warsaw')::date) + 63) r
       where r.room_code = me.room_code
    )
    select b.slot_date, b.first_hour, b.end_hour, b.machines, b.starts, b.ends
      from b
     where b.ends > now()
       and (b.has_sheet or exists (
         select 1 from public.bookings x
          where x.id = any (b.booking_ids) and me.room_joined_at is not null and x.created_at >= me.room_joined_at
       ))
     order by b.starts;
end;
$$;

revoke execute on function public.my_upcoming_blocks() from public, anon;
grant execute on function public.my_upcoming_blocks() to authenticated;
