-- The booking table (which hours are taken, and by which room) only for people
-- who may use bookings (the bookings mode) and only from today on, as the
-- privacy policy says: "Wszystkie zalogowane osoby z dostępem do zapisów".
create or replace function public.booking_grid(from_date date, to_date date)
returns table (slot_date date, hour smallint, machine smallint, mine boolean, label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  mode text := (select s.bookings_mode from public.settings s);
  first_day date := greatest(booking_grid.from_date, (now() at time zone 'Europe/Warsaw')::date);
begin
  if not (mode = 'on' or (mode = 'admins' and me.role = 'admin')) then
    return;
  end if;
  return query
    select x.slot_date, x.hour, x.machine, coalesce(x.room_code = me.room_code, false),
           case when x.status = 'ok' then x.room_code
                when x.status in ('unknown', 'ambiguous', 'segment') then left(x.normalized_value, 8)
           end
      from public.schedule_slots x
     where x.slot_date between first_day and booking_grid.to_date
    union
    select b.slot_date, h.hour::smallint, b.machine, b.room_code = me.room_code, b.room_code
      from public.bookings b
     cross join lateral generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
     where b.status in ('pending', 'active')
       and b.slot_date between first_day and booking_grid.to_date
       and not exists (
         select 1 from public.schedule_slots x
          where x.slot_date = b.slot_date and x.hour = h.hour and x.machine = b.machine
       );
end;
$$;
