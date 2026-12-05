-- Segments and per-person limits.
-- * rooms.seats: people living in the room (1 or 2), editable by the admin.
-- * A sheet value matching several rooms ("405" -> 405A1, 405A2) is a slot of
--   the whole segment (status 'segment', rooms in segment_rooms) instead of
--   waiting for the admin; an admin alias still wins.
-- * start_drying() links the room's own free slot first, else a free slot of
--   its segment; a slot is linked to at most one drying entry.
-- * Limits are per person: a room's limit = per-person limit x its seats, a
--   segment's limit = per-person limit x the seats of all its rooms.

-- ---------------------------------------------------------------------------
-- Seats per room
-- ---------------------------------------------------------------------------

-- Default for new rooms: letter + digit (405A1) = 1, letter A (215A) = 1,
-- any other letter (409B) or a bare number (300) = 2.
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

alter table public.rooms add column seats smallint check (seats in (1, 2));
update public.rooms set seats = public.default_room_seats(code);
alter table public.rooms alter column seats set not null;
-- 0 = "not given": the trigger below replaces it (the check never lets 0 stay).
alter table public.rooms alter column seats set default 0;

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
-- Segment slots
-- ---------------------------------------------------------------------------

alter table public.schedule_slots add column segment_rooms text[] not null default '{}';
alter table public.schedule_slots drop constraint schedule_slots_status_check;
alter table public.schedule_slots add constraint schedule_slots_status_check
  check (status in ('ok', 'unknown', 'ambiguous', 'ignored', 'segment'));
alter table public.schedule_slots add constraint schedule_slots_segment_check
  check ((status = 'segment') = (cardinality(segment_rooms) > 1));
create index schedule_slots_segment_idx on public.schedule_slots using gin (segment_rooms)
  where status = 'segment';

alter table public.sheet_issues drop constraint sheet_issues_kind_check;
alter table public.sheet_issues add constraint sheet_issues_kind_check
  check (kind in ('unknown', 'ambiguous', 'segment'));

-- ---------------------------------------------------------------------------
-- One drying entry per slot
-- ---------------------------------------------------------------------------

-- Earlier entries could share a slot: keep the first, unlink the rest.
update public.drying_sessions d
   set slot_id = null
  from (
    select id, row_number() over (partition by slot_id order by started_at, id) as n
      from public.drying_sessions
     where slot_id is not null
  ) x
 where x.id = d.id and x.n > 1;

create unique index drying_sessions_slot_key on public.drying_sessions (slot_id) where slot_id is not null;

-- Laundry hung up: starts the drying timer and links the latest free slot of
-- the room from the last 24 hours, or else the latest free slot of a segment
-- the room belongs to.
create or replace function public.start_drying(photo_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller(start_drying.photo_path);
  linked_slot bigint;
  new_id uuid;
begin
  if start_drying.photo_path is null then
    raise exception 'Zdjęcie jest wymagane' using errcode = '22023';
  end if;
  if me.room_code is null then
    raise exception 'Najpierw wybierz pokój' using errcode = '22023';
  end if;

  select s.id into linked_slot
    from public.schedule_slots s
   where (s.room_code = me.room_code or (s.status = 'segment' and me.room_code = any (s.segment_rooms)))
     and public.slot_start(s.slot_date, s.hour) <= now()
     and public.slot_start(s.slot_date, s.hour) > now() - interval '24 hours'
     and not exists (select 1 from public.drying_sessions d where d.slot_id = s.id)
   order by s.room_code is not distinct from me.room_code desc, public.slot_start(s.slot_date, s.hour) desc
   limit 1;

  begin
    insert into public.drying_sessions (room_code, created_by, photo_path, slot_id)
    values (me.room_code, me.id, start_drying.photo_path, linked_slot)
    returning id into new_id;
  exception when unique_violation then
    -- Someone from the segment took the same slot a moment earlier.
    insert into public.drying_sessions (room_code, created_by, photo_path, slot_id)
    values (me.room_code, me.id, start_drying.photo_path, null)
    returning id into new_id;
  end;
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Applying the sheet and admin decisions (segment_rooms kept consistent)
-- ---------------------------------------------------------------------------

-- slots: [{slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab, segment_rooms}]
create or replace function public.apply_schedule(slots jsonb, issues jsonb, dates date[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  delete from public.schedule_slots s
   where s.slot_date = any (dates)
     and not exists (
       select 1 from jsonb_to_recordset(slots) as x(slot_date date, hour smallint, machine smallint)
        where x.slot_date = s.slot_date and x.hour = s.hour and x.machine = s.machine
     );

  insert into public.schedule_slots
    (slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab, segment_rooms, synced_at)
  select x.slot_date, x.hour, x.machine, x.raw_value, x.normalized_value, x.room_code, x.status, x.sheet_tab,
         coalesce(x.segment_rooms, '{}'), now()
    from jsonb_to_recordset(slots) as x(
      slot_date date, hour smallint, machine smallint, raw_value text, normalized_value text,
      room_code text, status text, sheet_tab text, segment_rooms text[]
    )
  on conflict (slot_date, hour, machine) do update
    set raw_value = excluded.raw_value, normalized_value = excluded.normalized_value,
        room_code = excluded.room_code, status = excluded.status, sheet_tab = excluded.sheet_tab,
        segment_rooms = excluded.segment_rooms, synced_at = excluded.synced_at;
  get diagnostics changed = row_count;

  -- Issues reported by this sync. One resolved earlier is reopened (the alias
  -- or room behind it is gone), except an admin's "not a room".
  insert into public.sheet_issues as i (normalized_value, example_raw, kind, candidates, occurrences)
  select x.normalized_value, x.example_raw, x.kind, coalesce(x.candidates, '{}'), x.occurrences
    from jsonb_to_recordset(issues) as x(
      normalized_value text, example_raw text, kind text, candidates text[], occurrences integer
    )
  on conflict (normalized_value) do update
    set example_raw = excluded.example_raw, kind = excluded.kind, candidates = excluded.candidates,
        occurrences = excluded.occurrences, last_seen = now(),
        resolution = case when i.resolution = 'ignored' then i.resolution end,
        resolved_at = case when i.resolution = 'ignored' then i.resolved_at end,
        resolved_by = case when i.resolution = 'ignored' then i.resolved_by end;

  -- Open issues this sync no longer reports are settled.
  update public.sheet_issues i
     set resolution = 'auto', resolved_at = now(), resolved_by = null
   where i.resolved_at is null
     and not exists (
       select 1 from jsonb_to_recordset(issues) as x(normalized_value text)
        where x.normalized_value = i.normalized_value
     );
  return changed;
end;
$$;

create or replace function public.resolve_sheet_issue(normalized_value text, room_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rooms r where r.code = resolve_sheet_issue.room_code) then
    raise exception 'Nie ma takiego pokoju' using errcode = '22023';
  end if;

  insert into public.room_aliases (normalized_raw, room_code, created_by)
  values (resolve_sheet_issue.normalized_value, resolve_sheet_issue.room_code, me.id)
  on conflict (normalized_raw) do update set room_code = excluded.room_code, created_by = excluded.created_by;

  update public.schedule_slots s
     set room_code = resolve_sheet_issue.room_code, status = 'ok', segment_rooms = '{}'
   where s.normalized_value = resolve_sheet_issue.normalized_value;

  update public.sheet_issues i
     set resolution = 'alias', resolved_at = now(), resolved_by = me.id
   where i.normalized_value = resolve_sheet_issue.normalized_value;
end;
$$;

create or replace function public.accept_sheet_rooms(codes text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  added integer;
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  insert into public.rooms (code) select distinct unnest(codes) on conflict (code) do nothing;
  get diagnostics added = row_count;

  update public.schedule_slots s
     set room_code = s.normalized_value, status = 'ok', segment_rooms = '{}'
   where s.status <> 'ok' and s.normalized_value = any (codes);

  update public.sheet_issues i
     set resolution = 'room', resolved_at = now(), resolved_by = me.id
   where i.normalized_value = any (codes) and i.resolved_at is null;
  return added;
end;
$$;

-- ---------------------------------------------------------------------------
-- Per-person limits
-- ---------------------------------------------------------------------------

alter table public.settings rename column daily_limit_hours to daily_limit_per_person_hours;
alter table public.settings rename column weekly_limit_hours to weekly_limit_per_person_hours;
-- House rules in the sheet: 3 h per person per week; no daily limit.
alter table public.settings alter column weekly_limit_per_person_hours set default 3;
alter table public.settings alter column daily_limit_per_person_hours set default null;
update public.settings set weekly_limit_per_person_hours = 3, daily_limit_per_person_hours = null;

drop function public.admin_limit_violations(date, date);
drop function public.limit_violations(date, date);

-- Rooms: own slots vs per-person limit x seats. Segments (only where the sheet
-- has segment slots): segment slots + own slots of its rooms vs per-person
-- limit x seats of all its rooms.
create function public.limit_violations(from_date date, to_date date)
returns table (
  room_code text, segment_rooms text[], period text, period_start date, hours integer, limit_hours integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select daily_limit_per_person_hours as daily, weekly_limit_per_person_hours as weekly from public.settings
  ),
  counted as (
    select x.room_code, x.segment_rooms, x.status, p.period, p.period_start
      from public.schedule_slots x
     cross join lateral (
       values ('day'::text, x.slot_date), ('week'::text, date_trunc('week', x.slot_date)::date)
     ) as p(period, period_start)
     where x.status in ('ok', 'segment')
       and x.slot_date between date_trunc('week', from_date)::date and to_date
       and (p.period = 'week' or x.slot_date >= from_date)
  ),
  room_hours as (
    select c.room_code, c.period, c.period_start, count(*)::integer as hours
      from counted c
     where c.status = 'ok'
     group by c.room_code, c.period, c.period_start
  ),
  segments as (select distinct c.segment_rooms from counted c where c.status = 'segment'),
  segment_hours as (
    select g.segment_rooms, c.period, c.period_start, count(*)::integer as hours
      from segments g
      join counted c
        on (c.status = 'segment' and c.segment_rooms = g.segment_rooms)
        or (c.status = 'ok' and c.room_code = any (g.segment_rooms))
     group by g.segment_rooms, c.period, c.period_start
    having bool_or(c.status = 'segment')
  ),
  limited as (
    select h.room_code, '{}'::text[] as segment_rooms, h.period, h.period_start, h.hours,
           (case h.period when 'day' then s.daily else s.weekly end)
             * coalesce((select r.seats from public.rooms r where r.code = h.room_code), 1) as limit_hours
      from room_hours h, s
    union all
    select null, g.segment_rooms, g.period, g.period_start, g.hours,
           (case g.period when 'day' then s.daily else s.weekly end)
             * coalesce((select sum(r.seats)::integer from public.rooms r where r.code = any (g.segment_rooms)),
                        cardinality(g.segment_rooms))
      from segment_hours g, s
  )
  select l.room_code, l.segment_rooms, l.period, l.period_start, l.hours, l.limit_hours
    from limited l
   where l.limit_hours is not null and l.hours > l.limit_hours
   order by l.period_start desc, l.hours desc;
$$;

revoke execute on function public.limit_violations(date, date) from public, anon, authenticated;
grant execute on function public.limit_violations(date, date) to service_role;

create function public.admin_limit_violations(from_date date, to_date date)
returns table (
  room_code text, segment_rooms text[], period text, period_start date, hours integer, limit_hours integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  return query select * from public.limit_violations(from_date, to_date);
end;
$$;

revoke execute on function public.admin_limit_violations(date, date) from public, anon;
grant execute on function public.admin_limit_violations(date, date) to authenticated;
