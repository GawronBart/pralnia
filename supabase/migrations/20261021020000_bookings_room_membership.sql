-- Bookings follow room membership like the laundry on the rack: a resident
-- sees and cancels only the room's bookings made since they joined the room
-- (the privacy policy says so). Someone who has just picked a room cannot see
-- or cancel the bookings the room had before. Admins are not affected.

drop policy bookings_select on public.bookings;
create policy bookings_select on public.bookings
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and (
      (select public.is_admin())
      or exists (
        select 1 from public.profiles p
         where p.id = (select auth.uid())
           and p.room_code = bookings.room_code
           and bookings.created_at >= p.room_joined_at
      )
    )
  );

-- A booking the person may cancel: their room's, made since they joined it.
create function public.booking_of_my_room(me public.profiles, b public.bookings)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select b.room_code = me.room_code and me.room_joined_at is not null and b.created_at >= me.room_joined_at;
$$;

revoke execute on function public.booking_of_my_room(public.profiles, public.bookings) from public, anon, authenticated;
grant execute on function public.booking_of_my_room(public.profiles, public.bookings) to service_role;

create or replace function public.check_cancel_booking(user_id uuid, booking_id uuid)
returns public.bookings
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.booking_actor(check_cancel_booking.user_id);
  b public.bookings;
  deadline integer := (select s.booking_cancel_deadline_minutes from public.settings s);
  starts timestamptz;
begin
  select * into b from public.bookings x where x.id = check_cancel_booking.booking_id;
  if b.id is null then
    raise exception 'Nie znaleziono zapisu' using errcode = 'P0002';
  end if;
  if me.role = 'admin' then
    return b;
  end if;
  if not public.booking_of_my_room(me, b) then
    raise exception 'To zapis innego pokoju' using errcode = '42501';
  end if;
  if b.status <> 'active' then
    raise exception 'Ten zapis nie jest aktywny' using errcode = '22023';
  end if;
  starts := public.slot_start(b.slot_date, b.first_hour);
  if starts <= now() then
    raise exception 'Ten termin już minął' using errcode = '22023';
  end if;
  if deadline is not null and now() > starts - make_interval(mins => deadline) then
    raise exception 'Wypisać się można było do %.',
      to_char((starts - make_interval(mins => deadline)) at time zone 'Europe/Warsaw', 'DD.MM HH24:MI')
      using errcode = '22023';
  end if;
  return b;
end;
$$;

-- The same rule when the cancellation is recorded (the function checks first,
-- this keeps the database safe on its own).
create or replace function public.finish_cancel_booking(user_id uuid, booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.booking_actor(finish_cancel_booking.user_id);
  b public.bookings;
begin
  select * into b from public.bookings x where x.id = finish_cancel_booking.booking_id;
  if b.id is not null and me.role <> 'admin' and not public.booking_of_my_room(me, b) then
    raise exception 'To zapis innego pokoju' using errcode = '42501';
  end if;

  update public.bookings x
     set status = case when me.role = 'admin' and me.room_code is distinct from x.room_code
                       then 'deleted' else 'cancelled' end,
         ended_at = now(), ended_by = finish_cancel_booking.user_id
   where x.id = finish_cancel_booking.booking_id and x.status in ('active', 'conflict', 'pending')
  returning * into b;
  if b.id is null then
    raise exception 'Ten zapis nie jest aktywny' using errcode = '22023';
  end if;

  delete from public.schedule_slots x
   where x.slot_date = b.slot_date and x.machine = b.machine
     and x.hour between b.first_hour and b.first_hour + b.hours - 1
     and x.status = 'ok' and x.room_code = b.room_code;
end;
$$;
