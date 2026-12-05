-- Bookings made in the app and written into the schedule sheet.
--   * A booking is for a room (anyone from the room books and cancels), one
--     machine, one day and one or more consecutive hours.
--   * The "bookings" Edge Function writes the sheet; it alone creates and
--     finishes bookings (service role), so a pending booking always belongs to
--     a write in progress. Residents only read.
--   * The limit is the one of the sheet: per person x seats of the room (and of
--     a segment), counting the sheet and the app's bookings not synced yet.

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

alter table public.settings
  add column bookings_mode text not null default 'off'
    constraint settings_bookings_mode_check check (bookings_mode in ('off', 'admins', 'on')),
  -- Cancelling is possible until this many minutes before the start; null = until the start.
  add column booking_cancel_deadline_minutes integer
    constraint settings_booking_cancel_deadline_check check (booking_cancel_deadline_minutes between 0 and 10080),
  -- Reminder before a booking; null = none.
  add column booking_reminder_minutes integer default 30
    constraint settings_booking_reminder_check check (booking_reminder_minutes between 1 and 1440);

grant update (bookings_mode, booking_cancel_deadline_minutes, booking_reminder_minutes)
  on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- What the sheet offers: one row per day and machine (filled by sync-sheet),
-- so the app knows which days, hours and machines can be booked.
-- ---------------------------------------------------------------------------

create table public.schedule_columns (
  slot_date date not null,
  machine smallint not null check (machine between 1 and 9),
  first_hour smallint not null check (first_hour between 0 and 23),
  last_hour smallint not null,
  sheet_tab text not null,
  synced_at timestamptz not null default now(),
  primary key (slot_date, machine),
  check (last_hour between first_hour and 23)
);

alter table public.schedule_columns enable row level security;
revoke all on public.schedule_columns from anon, authenticated;
grant select on public.schedule_columns to authenticated;
grant all on public.schedule_columns to service_role;

create policy schedule_columns_select on public.schedule_columns
  for select to authenticated using ((select public.current_user_has_access()));

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms (code) on update cascade,
  slot_date date not null,
  first_hour smallint not null check (first_hour between 0 and 23),
  hours smallint not null check (hours between 1 and 18),
  machine smallint not null check (machine between 1 and 9),
  -- pending: being written; active: in the sheet; cancelled: by the room;
  -- deleted: by an admin; removed_in_sheet / conflict: someone changed the
  -- sheet by hand; failed: the write did not happen.
  status text not null default 'pending'
    check (status in ('pending', 'active', 'cancelled', 'deleted', 'removed_in_sheet', 'conflict', 'failed')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  sheet_tab text,
  confirmed_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  -- Why it failed or what was found in the sheet (for the admin panel).
  detail text check (char_length(detail) <= 300),
  check (first_hour + hours <= 24),
  check ((status = 'active') = (confirmed_at is not null and ended_at is null)),
  -- One machine, one hour, one live booking.
  constraint bookings_no_overlap exclude using gist (
    slot_date with =,
    machine with =,
    int4range(first_hour, first_hour + hours) with &&
  ) where (status in ('pending', 'active'))
);

create index bookings_room_idx on public.bookings (room_code, slot_date);
create index bookings_date_idx on public.bookings (slot_date) where status in ('pending', 'active');

alter table public.bookings enable row level security;
revoke all on public.bookings from anon, authenticated;
grant select on public.bookings to authenticated;
grant all on public.bookings to service_role;

-- The current room's bookings, or all of them for admins.
create policy bookings_select on public.bookings
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and (
      (select public.is_admin())
      or room_code = (select p.room_code from public.profiles p where p.id = (select auth.uid()))
    )
  );

-- ---------------------------------------------------------------------------
-- Limit
-- ---------------------------------------------------------------------------

-- Hours of `rooms` between two days: their own slots in the sheet, slots of
-- the segment `segment` (if given), and live app bookings not in the sheet yet.
create function public.planned_hours(rooms text[], segment text[], from_date date, to_date date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select count(*)::integer
      from public.schedule_slots x
     where x.slot_date between planned_hours.from_date and planned_hours.to_date
       and (
         (x.status = 'ok' and x.room_code = any (planned_hours.rooms))
         or (planned_hours.segment is not null and x.status = 'segment' and x.segment_rooms = planned_hours.segment)
       )
  ) + (
    select count(*)::integer
      from public.bookings b
     cross join lateral generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
     where b.status in ('pending', 'active')
       and b.room_code = any (planned_hours.rooms)
       and b.slot_date between planned_hours.from_date and planned_hours.to_date
       and not exists (
         select 1 from public.schedule_slots x
          where x.slot_date = b.slot_date and x.hour = h.hour and x.machine = b.machine
            and x.status = 'ok' and x.room_code = b.room_code
       )
  );
$$;

-- Null when `hours` more hours on `slot_date` fit the room's limits (and the
-- limits of segments it belongs to), otherwise the message for the resident.
create function public.booking_limit_problem(room text, slot_date date, hours integer)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.settings;
  period text;
  per_person integer;
  d0 date;
  d1 date;
  seg text[];
  lim integer;
  used integer;
begin
  select * into s from public.settings;
  foreach period in array array['week', 'day'] loop
    per_person := case period when 'week' then s.weekly_limit_per_person_hours else s.daily_limit_per_person_hours end;
    continue when per_person is null;
    d0 := case period when 'week' then date_trunc('week', booking_limit_problem.slot_date)::date
                      else booking_limit_problem.slot_date end;
    d1 := case period when 'week' then d0 + 6 else d0 end;

    lim := per_person * coalesce((select r.seats from public.rooms r where r.code = booking_limit_problem.room), 1);
    used := public.planned_hours(array[booking_limit_problem.room], null, d0, d1);
    if used + booking_limit_problem.hours > lim then
      return case period
        when 'week' then format('Zapis przekracza limit pokoju na tydzień od %s: zostało %s h z %s h.',
                                to_char(d0, 'DD.MM'), greatest(lim - used, 0), lim)
        else format('Zapis przekracza limit pokoju na dzień %s: zostało %s h z %s h.',
                    to_char(d0, 'DD.MM'), greatest(lim - used, 0), lim)
      end;
    end if;

    -- Segments the sheet uses this period that include the room.
    for seg in
      select distinct x.segment_rooms from public.schedule_slots x
       where x.status = 'segment' and x.slot_date between d0 and d1
         and booking_limit_problem.room = any (x.segment_rooms)
    loop
      lim := per_person * coalesce((select sum(r.seats)::integer from public.rooms r where r.code = any (seg)),
                                   cardinality(seg));
      used := public.planned_hours(seg, seg, d0, d1);
      if used + booking_limit_problem.hours > lim then
        return case period
          when 'week' then format('Zapis przekracza limit segmentu %s na tydzień od %s: zostało %s h z %s h.',
                                  array_to_string(seg, ', '), to_char(d0, 'DD.MM'), greatest(lim - used, 0), lim)
          else format('Zapis przekracza limit segmentu %s na dzień %s: zostało %s h z %s h.',
                      array_to_string(seg, ', '), to_char(d0, 'DD.MM'), greatest(lim - used, 0), lim)
        end;
      end if;
    end loop;
  end loop;
  return null;
end;
$$;

-- For the booking screen: the caller's room, hours planned and the weekly limit.
create function public.my_booking_quota(week_start date)
returns table (room_code text, used_hours integer, limit_hours integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  d0 date := date_trunc('week', my_booking_quota.week_start)::date;
begin
  if me.room_code is null then
    raise exception 'Najpierw wybierz pokój' using errcode = '22023';
  end if;
  return query
    select me.room_code,
           public.planned_hours(array[me.room_code], null, d0, d0 + 6),
           (select s.weekly_limit_per_person_hours * coalesce(r.seats, 1)
              from public.settings s left join public.rooms r on r.code = me.room_code);
end;
$$;

-- For the booking screen: taken hours (sheet and live app bookings) between
-- two days, and whether they are the caller's room's.
create function public.booking_grid(from_date date, to_date date)
returns table (slot_date date, hour smallint, machine smallint, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  return query
    select x.slot_date, x.hour, x.machine, coalesce(x.room_code = me.room_code, false)
      from public.schedule_slots x
     where x.slot_date between booking_grid.from_date and booking_grid.to_date
    union
    select b.slot_date, h.hour::smallint, b.machine, b.room_code = me.room_code
      from public.bookings b
     cross join lateral generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
     where b.status in ('pending', 'active')
       and b.slot_date between booking_grid.from_date and booking_grid.to_date
       and not exists (
         select 1 from public.schedule_slots x
          where x.slot_date = b.slot_date and x.hour = h.hour and x.machine = b.machine
       );
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking and cancelling (the "bookings" Edge Function only)
-- ---------------------------------------------------------------------------

-- The person behind a request, checked like assert_caller but for a user id
-- the function took from a verified token.
create function public.booking_actor(user_id uuid)
returns public.profiles
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles p where p.id = booking_actor.user_id;
  if me.id is null or not public.email_has_access(me.email) then
    raise exception 'Brak dostępu' using errcode = '42501';
  end if;
  return me;
end;
$$;

-- Step 1 of a booking: checks and a pending row that holds the hours. The
-- function then writes the sheet and calls confirm_booking or fail_booking.
create function public.begin_booking(user_id uuid, slot_date date, first_hour integer, hours integer, machine integer)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.booking_actor(begin_booking.user_id);
  mode text := (select s.bookings_mode from public.settings s);
  problem text;
  created public.bookings;
begin
  if mode = 'off' or (mode = 'admins' and me.role <> 'admin') then
    raise exception 'Zapisy są wyłączone' using errcode = '22023';
  end if;
  if me.room_code is null then
    raise exception 'Najpierw wybierz pokój' using errcode = '22023';
  end if;
  if begin_booking.hours is null or begin_booking.hours not between 1 and 18
     or begin_booking.first_hour is null or begin_booking.first_hour not between 0 and 23
     or begin_booking.first_hour + begin_booking.hours > 24 then
    raise exception 'Nieprawidłowy termin' using errcode = '22023';
  end if;
  if public.slot_start(begin_booking.slot_date, begin_booking.first_hour::smallint) <= now() then
    raise exception 'Ten termin już minął' using errcode = '22023';
  end if;

  -- A write that never finished (function stopped) does not hold hours forever.
  update public.bookings b
     set status = 'failed', ended_at = now(), detail = 'Zapis nie został dokończony.'
   where b.status = 'pending' and b.created_at < now() - interval '2 minutes';

  -- One booking at a time: two roommates, or two rooms of one segment, cannot
  -- both fit the last hour of a limit (bookings are few, one lock is enough).
  perform pg_advisory_xact_lock(hashtext('bookings'));

  -- Only days, machines and hours the sheet has.
  if not exists (
    select 1 from public.schedule_columns c
     where c.slot_date = begin_booking.slot_date and c.machine = begin_booking.machine
       and begin_booking.first_hour >= c.first_hour
       and begin_booking.first_hour + begin_booking.hours - 1 <= c.last_hour
  ) then
    raise exception 'Nieprawidłowy termin' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.schedule_slots x
     where x.slot_date = begin_booking.slot_date and x.machine = begin_booking.machine
       and x.hour between begin_booking.first_hour and begin_booking.first_hour + begin_booking.hours - 1
  ) then
    raise exception 'Ten termin jest już zajęty' using errcode = '23505';
  end if;

  problem := public.booking_limit_problem(me.room_code, begin_booking.slot_date, begin_booking.hours);
  if problem is not null then
    raise exception '%', problem using errcode = '22023';
  end if;

  begin
    insert into public.bookings (room_code, slot_date, first_hour, hours, machine, created_by)
    values (me.room_code, begin_booking.slot_date, begin_booking.first_hour, begin_booking.hours,
            begin_booking.machine, me.id)
    returning * into created;
  exception when exclusion_violation then
    raise exception 'Ten termin jest już zajęty' using errcode = '23505';
  end;
  return created;
end;
$$;

-- Step 2: the room is in the sheet. The slots are recorded right away, so the
-- screen and the limit do not wait for the next sync.
create function public.confirm_booking(booking_id uuid, sheet_tab text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings;
begin
  update public.bookings x
     set status = 'active', confirmed_at = now(), sheet_tab = confirm_booking.sheet_tab
   where x.id = confirm_booking.booking_id and x.status = 'pending'
  returning * into b;
  if b.id is null then
    raise exception 'Nie znaleziono zapisu' using errcode = 'P0002';
  end if;

  insert into public.schedule_slots
    (slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab, segment_rooms, synced_at)
  select b.slot_date, h.hour, b.machine, b.room_code, b.room_code, b.room_code, 'ok', b.sheet_tab, '{}', now()
    from generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
  on conflict on constraint schedule_slots_slot_date_hour_machine_key do update
    set raw_value = excluded.raw_value, normalized_value = excluded.normalized_value,
        room_code = excluded.room_code, status = excluded.status, sheet_tab = excluded.sheet_tab,
        segment_rooms = excluded.segment_rooms, synced_at = excluded.synced_at;
end;
$$;

-- Step 2, the other way: nothing was written (taken meanwhile, sheet error).
create function public.fail_booking(booking_id uuid, detail text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.bookings x
     set status = 'failed', ended_at = now(), detail = left(fail_booking.detail, 300)
   where x.id = fail_booking.booking_id and x.status = 'pending';
$$;

-- Cancelling, step 1: may this person cancel it now? Anyone from the room
-- until the deadline; admins always (and without the deadline).
create function public.check_cancel_booking(user_id uuid, booking_id uuid)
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
  if b.room_code is distinct from me.room_code then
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

-- Cancelling, step 2: the function cleared the cells (only where our room still was).
-- An admin removing another room's booking "deletes" it (the room is told).
create function public.finish_cancel_booking(user_id uuid, booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.booking_actor(finish_cancel_booking.user_id);
  b public.bookings;
begin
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

revoke execute on function
  public.planned_hours(text[], text[], date, date),
  public.booking_limit_problem(text, date, integer),
  public.booking_actor(uuid),
  public.begin_booking(uuid, date, integer, integer, integer),
  public.confirm_booking(uuid, text),
  public.fail_booking(uuid, text),
  public.check_cancel_booking(uuid, uuid),
  public.finish_cancel_booking(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.planned_hours(text[], text[], date, date),
  public.booking_limit_problem(text, date, integer),
  public.booking_actor(uuid),
  public.begin_booking(uuid, date, integer, integer, integer),
  public.confirm_booking(uuid, text),
  public.fail_booking(uuid, text),
  public.check_cancel_booking(uuid, uuid),
  public.finish_cancel_booking(uuid, uuid)
  to service_role;

revoke execute on function public.my_booking_quota(date), public.booking_grid(date, date) from public, anon;
grant execute on function public.my_booking_quota(date), public.booking_grid(date, date) to authenticated;
