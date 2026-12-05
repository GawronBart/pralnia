-- Stage 2: laundry on the drying rack.
-- Residents never write these tables directly: every change goes through a
-- security-definer function that takes the time from the database (now()),
-- never from the client or from photo EXIF data.

-- ---------------------------------------------------------------------------
-- Schedule slots (filled from the spreadsheet in stage 4; test rows in seed)
-- ---------------------------------------------------------------------------

create table public.schedule_slots (
  id bigint generated always as identity primary key,
  slot_date date not null,
  -- Start hour in Europe/Warsaw; each slot lasts one hour (06–07 … 23–24).
  hour smallint not null check (hour between 0 and 23),
  machine smallint not null check (machine in (3, 4)),
  raw_value text not null,
  room_code text references public.rooms (code) on update cascade,
  status text not null check (status in ('ok', 'unknown', 'ambiguous')),
  synced_at timestamptz not null default now(),
  unique (slot_date, hour, machine),
  check ((status = 'ok') = (room_code is not null))
);

create index schedule_slots_room_idx on public.schedule_slots (room_code, slot_date, hour);

create function public.slot_start(slot_date date, hour smallint)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (slot_date + make_time(hour, 0, 0)) at time zone 'Europe/Warsaw';
$$;

-- ---------------------------------------------------------------------------
-- Drying sessions and "still hanging" reports
-- ---------------------------------------------------------------------------

create table public.drying_sessions (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms (code) on update cascade,
  created_by uuid references auth.users (id) on delete set null,
  -- Storage object paths; set to null when the photo is purged or its author
  -- deletes their account.
  photo_path text,
  started_at timestamptz not null default now(),
  slot_id bigint references public.schedule_slots (id) on delete set null,
  collected_at timestamptz,
  collected_by uuid references auth.users (id) on delete set null,
  collected_photo_path text,
  photos_deleted_at timestamptz,
  check (collected_at is null or collected_at >= started_at)
);

create index drying_sessions_active_idx on public.drying_sessions (room_code)
  where collected_at is null;
create index drying_sessions_collected_idx on public.drying_sessions (collected_at);

create table public.still_hanging_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.drying_sessions (id) on delete cascade,
  reported_by uuid references auth.users (id) on delete set null,
  reported_at timestamptz not null default now(),
  note text check (char_length(note) <= 300),
  photo_path text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  resolution text check (resolution in ('reopened', 'dismissed')),
  unique (session_id, reported_by),
  check ((resolved_at is null) = (resolution is null))
);

create index still_hanging_reports_open_idx on public.still_hanging_reports (reported_at)
  where resolved_at is null;

-- ---------------------------------------------------------------------------
-- Privileges and RLS: read-only for users, writes through functions below
-- ---------------------------------------------------------------------------

alter table public.schedule_slots enable row level security;
alter table public.drying_sessions enable row level security;
alter table public.still_hanging_reports enable row level security;

revoke all on public.schedule_slots, public.drying_sessions, public.still_hanging_reports
  from anon, authenticated;
grant select on public.schedule_slots, public.drying_sessions, public.still_hanging_reports
  to authenticated;
grant all on public.schedule_slots, public.drying_sessions, public.still_hanging_reports
  to service_role;

create policy schedule_slots_select on public.schedule_slots
  for select to authenticated using ((select public.current_user_has_access()));

-- Own room's sessions (any roommate), or everything for admins. Every policy
-- also requires current access, so a revoked tester's still-valid token reads nothing.
create policy drying_sessions_select on public.drying_sessions
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and (
      (select public.is_admin())
      or room_code = (select p.room_code from public.profiles p where p.id = (select auth.uid()))
    )
  );

create policy still_hanging_reports_select on public.still_hanging_reports
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and ((select public.is_admin()) or reported_by = (select auth.uid()))
  );

-- Storage: users may only upload into their own folder "<user id>/…".
-- Reading happens through short-lived signed URLs created by the server
-- after the database has authorized the request, so there is no read policy.
create policy drying_photos_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'drying-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.current_user_has_access())
  );

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Raises unless the caller is logged in, still has access and (optionally)
-- the photo path is an object the caller uploaded.
create function public.assert_caller(photo_path text default null)
returns public.profiles
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or not public.email_has_access(me.email) then
    raise exception 'Brak dostępu' using errcode = '42501';
  end if;
  if assert_caller.photo_path is not null and not exists (
    select 1 from storage.objects o
     where o.bucket_id = 'drying-photos'
       and o.name = assert_caller.photo_path
       and o.owner_id = auth.uid()::text
  ) then
    raise exception 'Nieznane zdjęcie' using errcode = '22023';
  end if;
  return me;
end;
$$;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------

-- Laundry hung up: starts the drying timer and links the room's latest slot
-- that started within the last 24 hours (null if there is none).
create function public.start_drying(photo_path text)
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
   where s.room_code = me.room_code
     and public.slot_start(s.slot_date, s.hour) <= now()
     and public.slot_start(s.slot_date, s.hour) > now() - interval '24 hours'
   order by public.slot_start(s.slot_date, s.hour) desc
   limit 1;

  insert into public.drying_sessions (room_code, created_by, photo_path, slot_id)
  values (me.room_code, me.id, start_drying.photo_path, linked_slot)
  returning id into new_id;
  return new_id;
end;
$$;

-- "Zabrałem pranie": any resident of the session's room (or an admin).
create function public.collect_drying(session_id uuid, photo_path text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller(collect_drying.photo_path);
  s public.drying_sessions;
begin
  select * into s from public.drying_sessions d where d.id = collect_drying.session_id for update;
  if s.id is null or (s.room_code is distinct from me.room_code and me.role <> 'admin') then
    raise exception 'Nie znaleziono wpisu' using errcode = 'P0002';
  end if;
  if s.collected_at is not null then
    raise exception 'Ten wpis jest już zamknięty' using errcode = '22023';
  end if;
  update public.drying_sessions
     set collected_at = now(), collected_by = me.id, collected_photo_path = collect_drying.photo_path
   where id = s.id;
end;
$$;

-- "Pranie dalej wisi": any resident, for entries closed in the last 48 hours.
create function public.report_still_hanging(session_id uuid, note text default null, photo_path text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller(report_still_hanging.photo_path);
  s public.drying_sessions;
  new_id uuid;
begin
  select * into s from public.drying_sessions d where d.id = report_still_hanging.session_id;
  if s.id is null or s.collected_at is null or s.collected_at < now() - interval '48 hours' then
    raise exception 'Można zgłaszać tylko wpisy zamknięte w ciągu ostatnich 48 h'
      using errcode = '22023';
  end if;
  insert into public.still_hanging_reports (session_id, reported_by, note, photo_path)
  values (s.id, me.id, nullif(btrim(report_still_hanging.note), ''), report_still_hanging.photo_path)
  returning id into new_id;
  return new_id;
exception
  when unique_violation then
    raise exception 'Ten wpis już zgłosiłeś' using errcode = '23505';
end;
$$;

-- Admin decision on a report. "reopened" puts the laundry back on the rack:
-- the timer keeps counting from the original started_at.
create function public.resolve_still_hanging(report_id uuid, resolution text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  r public.still_hanging_reports;
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  if resolve_still_hanging.resolution not in ('reopened', 'dismissed') then
    raise exception 'Nieznana decyzja' using errcode = '22023';
  end if;
  select * into r from public.still_hanging_reports x where x.id = resolve_still_hanging.report_id;
  if r.id is null or r.resolved_at is not null then
    raise exception 'Zgłoszenie nie istnieje albo jest już rozpatrzone' using errcode = '22023';
  end if;

  if resolve_still_hanging.resolution = 'reopened' then
    update public.drying_sessions
       set collected_at = null, collected_by = null
     where id = r.session_id;
  end if;
  -- One decision closes every open report about the same entry.
  update public.still_hanging_reports x
     set resolved_at = now(), resolved_by = me.id, resolution = resolve_still_hanging.resolution
   where x.session_id = r.session_id and x.resolved_at is null;
end;
$$;

-- What every logged-in resident sees on the rack: room and times only, no
-- photos and no names. Active entries plus those closed in the last 48 hours.
create function public.rack_overview()
returns table (
  id uuid,
  room_code text,
  started_at timestamptz,
  collected_at timestamptz,
  reported_by_me boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.room_code, d.started_at, d.collected_at,
         exists (
           select 1 from public.still_hanging_reports r
            where r.session_id = d.id and r.reported_by = auth.uid()
         )
    from public.drying_sessions d
   where public.current_user_has_access()
     and (d.collected_at is null or d.collected_at > now() - interval '48 hours')
   order by d.collected_at is not null, coalesce(d.collected_at, d.started_at) desc;
$$;

revoke execute on function
  public.assert_caller(text), public.start_drying(text), public.collect_drying(uuid, text),
  public.report_still_hanging(uuid, text, text), public.resolve_still_hanging(uuid, text),
  public.rack_overview()
  from public, anon;
grant execute on function
  public.start_drying(text), public.collect_drying(uuid, text),
  public.report_still_hanging(uuid, text, text), public.resolve_still_hanging(uuid, text),
  public.rack_overview()
  to authenticated;
revoke execute on function public.assert_caller(text) from authenticated;

-- ---------------------------------------------------------------------------
-- Account deletion: the app deletes the files first; this forgets the paths
-- for any deletion of an auth user (also when done by hand in Studio).
-- ---------------------------------------------------------------------------

create function public.forget_user_photos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.drying_sessions set photo_path = null where created_by = old.id;
  update public.drying_sessions set collected_photo_path = null where collected_by = old.id;
  update public.still_hanging_reports set photo_path = null where reported_by = old.id;
  return old;
end;
$$;

create trigger on_auth_user_deleted_forget_photos
before delete on auth.users
for each row execute function public.forget_user_photos();
