-- The weekly limit counts per person again: a room's limit = the setting x the
-- people living in the room (rooms.seats, as in 20261017030000; removed in
-- 20261126030000). One wash = one machine for one hour, Monday to Sunday.

-- ---------------------------------------------------------------------------
-- People per room
-- ---------------------------------------------------------------------------

-- Default: letter A (215A) = 1, letter + digit (405A1) = 1, any other letter
-- (409B) or a bare number (300) = 2. An admin changes single rooms in the panel.
create function public.default_room_seats(code text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case
    when default_room_seats.code ~ '[A-Z][0-9]$' then 1
    when default_room_seats.code ~ 'A$' then 1
    else 2
  end::smallint;
$$;

alter table public.rooms add column seats smallint;
update public.rooms set seats = public.default_room_seats(code);
-- 0 = "not given": the trigger below replaces it (the check never lets 0 stay).
alter table public.rooms alter column seats set default 0;
alter table public.rooms alter column seats set not null;
alter table public.rooms add constraint rooms_seats_check check (seats in (1, 2));

create function public.rooms_default_seats()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.seats is null or new.seats = 0 then
    new.seats := public.default_room_seats(new.code);
  end if;
  return new;
end;
$$;

create trigger rooms_default_seats
before insert on public.rooms
for each row execute function public.rooms_default_seats();

-- ---------------------------------------------------------------------------
-- The setting becomes the limit per person (its value stays)
-- ---------------------------------------------------------------------------
alter table public.settings rename column weekly_room_washes to weekly_washes_per_person;
alter table public.settings
  rename constraint settings_weekly_room_washes_check to settings_weekly_washes_per_person_check;

-- The only place that says what a room's limit is (null = no limit).
create function public.room_wash_limit(room text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select s.weekly_washes_per_person
         * coalesce((select r.seats from public.rooms r where r.code = room_wash_limit.room), 1)
    from public.settings s;
$$;

revoke execute on function public.room_wash_limit(text) from public, anon, authenticated;
grant execute on function public.room_wash_limit(text) to service_role;

create or replace function public.booking_limit_problem(room text, slot_date date, hours integer)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := public.room_wash_limit(booking_limit_problem.room);
  d0 date := date_trunc('week', booking_limit_problem.slot_date)::date;
  used integer;
begin
  if lim is null then
    return null;
  end if;
  used := public.room_washes(booking_limit_problem.room, d0, d0 + 6);
  if used + booking_limit_problem.hours > lim then
    return format('Zapis przekracza limit pokoju na tydzień od %s: zostało %s z %s prań.',
                  to_char(d0, 'DD.MM'), greatest(lim - used, 0), lim);
  end if;
  return null;
end;
$$;

create or replace function public.my_booking_quota(week_start date)
returns table (room_code text, used_washes integer, limit_washes integer)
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
           public.room_washes(me.room_code, d0, d0 + 6),
           public.room_wash_limit(me.room_code);
end;
$$;

-- The admin overview: rooms over their own weekly limit in the sheet.
create or replace function public.limit_violations(from_date date, to_date date)
returns table (room_code text, week_start date, washes integer, limit_washes integer)
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select x.room_code, date_trunc('week', x.slot_date)::date as week_start, count(*)::integer as washes
      from public.schedule_slots x
     where x.status = 'ok'
       and x.slot_date between date_trunc('week', limit_violations.from_date)::date and limit_violations.to_date
     group by 1, 2
  ),
  limited as (
    select c.*, public.room_wash_limit(c.room_code) as limit_washes from counted c
  )
  select l.room_code, l.week_start, l.washes, l.limit_washes
    from limited l
   where l.washes > l.limit_washes
   order by 2 desc, 3 desc;
$$;
