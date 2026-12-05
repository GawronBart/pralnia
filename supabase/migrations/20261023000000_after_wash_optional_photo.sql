-- After washing, and photos made optional.
--   * A push "Pranie już wywieszone?" some minutes after a slot ends (a booking
--     made in the app: its author, with the email fallback; an entry of the
--     room made by hand in the sheet: everyone in the room who sees bookings,
--     push only). Within an hour of that moment only, also at night, once per
--     slot, and not when the room has hung laundry since the slot began.
--   * Laundry hung within a few hours after the room's slot ends counts from
--     the end of the slot (never from before the person joined the room).
--   * Photos are optional when hanging and when collecting.

alter table public.settings
  -- Minutes after the end of a slot; null = no push.
  add column after_wash_minutes integer default 10
    constraint settings_after_wash_check check (after_wash_minutes between 1 and 180),
  -- Laundry hung this long after the slot ended counts from the end; null = always from the click.
  add column hang_grace_minutes integer default 180
    constraint settings_hang_grace_check check (hang_grace_minutes between 1 and 720);

grant update (after_wash_minutes, hang_grace_minutes) on public.settings to authenticated;

alter table public.drying_sessions add column from_slot_end boolean not null default false;

-- ---------------------------------------------------------------------------
-- Hanging and collecting
-- ---------------------------------------------------------------------------

create or replace function public.start_drying(photo_path text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller(start_drying.photo_path);
  slot public.schedule_slots;
  last_hour integer;
  slot_end timestamptz;
  grace interval;
  started timestamptz := now();
  from_end boolean := false;
  new_id uuid;
begin
  if me.room_code is null then
    raise exception 'Najpierw wybierz pokój' using errcode = '22023';
  end if;

  select s.* into slot
    from public.schedule_slots s
   where (s.room_code = me.room_code or (s.status = 'segment' and me.room_code = any (s.segment_rooms)))
     and public.slot_start(s.slot_date, s.hour) <= now()
     and public.slot_start(s.slot_date, s.hour) > now() - interval '24 hours'
     and not exists (select 1 from public.drying_sessions d where d.slot_id = s.id)
   order by s.room_code is not distinct from me.room_code desc, public.slot_start(s.slot_date, s.hour) desc
   limit 1;

  -- The slot ends with the last of its hours in a row on that machine.
  if slot.id is not null then
    last_hour := slot.hour;
    while exists (
      select 1 from public.schedule_slots n
       where n.slot_date = slot.slot_date and n.machine = slot.machine and n.hour = last_hour + 1
         and n.status = slot.status
         and n.room_code is not distinct from slot.room_code
         and n.normalized_value is not distinct from slot.normalized_value
    ) loop
      last_hour := last_hour + 1;
    end loop;
    slot_end := public.slot_start(slot.slot_date, slot.hour) + make_interval(hours => last_hour - slot.hour + 1);
    select make_interval(mins => s.hang_grace_minutes) into grace from public.settings s;
    if grace is not null and slot_end <= now() and now() - slot_end <= grace
       and (me.room_joined_at is null or slot_end >= me.room_joined_at) then
      started := slot_end;
      from_end := true;
    end if;
  end if;

  begin
    insert into public.drying_sessions (room_code, created_by, photo_path, slot_id, started_at, from_slot_end)
    values (me.room_code, me.id, start_drying.photo_path, slot.id, started, from_end)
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

-- "Pranie zabrane": the photo of the rack is optional again.
create or replace function public.collect_drying(session_id uuid, photo_path text default null)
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
  if s.id is null
     or (me.role <> 'admin' and (
           s.room_code is distinct from me.room_code
           or me.room_joined_at is null
           or s.started_at < me.room_joined_at
         )) then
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

-- ---------------------------------------------------------------------------
-- After washing
-- ---------------------------------------------------------------------------

alter table public.notification_dispatches drop constraint notification_dispatches_kind_check;
alter table public.notification_dispatches drop constraint notification_dispatches_target_check;
alter table public.notification_dispatches
  add constraint notification_dispatches_kind_check
    check (kind in ('reminder', 'escalation', 'report', 'booking_reminder', 'booking_changed', 'booking_after',
                    'sheet_reminder', 'sheet_after')),
  add constraint notification_dispatches_target_check check (
    case
      when kind = 'report' then report_id is not null and session_id is null and booking_id is null and slot_key is null
      when kind like 'sheet_%' then slot_key is not null and session_id is null and report_id is null and booking_id is null
      when kind like 'booking_%' then booking_id is not null and session_id is null and report_id is null and slot_key is null
      else session_id is not null and report_id is null and booking_id is null and slot_key is null
    end
  );

-- One push per entry made by hand and kind ("room|day|machine|first hour").
create function public.claim_sheet_dispatch(slot_key text, kind text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  if claim_sheet_dispatch.kind not like 'sheet_%' then
    raise exception 'Nieznany rodzaj powiadomienia' using errcode = '22023';
  end if;
  insert into public.notification_dispatches (kind, slot_key, seq)
  values (claim_sheet_dispatch.kind, claim_sheet_dispatch.slot_key, 0)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

-- Slots that ended `after_wash_minutes` ago (within the next hour), the room
-- has not hung laundry since they began and nobody was told yet. A booking
-- made in the app comes with its author; an entry from the sheet with its key.
create function public.after_wash_due()
returns table (
  kind text, booking_id uuid, slot_key text, user_id uuid, email text, locale text,
  room_code text, slot_date date, first_hour smallint, hours smallint, machine smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select make_interval(mins => x.after_wash_minutes) as after, x.bookings_mode
      from public.settings x
     where x.after_wash_minutes is not null and x.bookings_mode <> 'off'
  ),
  today as (select (now() at time zone 'Europe/Warsaw')::date as d),
  slots as (
    select 'booking_after'::text as kind, b.id as booking_id, null::text as slot_key,
           p.id as user_id, p.email, p.locale,
           b.room_code, b.slot_date, b.first_hour, b.hours, b.machine
      from public.bookings b
      join public.profiles p on p.id = b.created_by
     where b.status = 'active'
       and public.email_has_access(p.email)
       and b.slot_date >= (select d from today) - 1
    union all
    select 'sheet_after', null, e.room_code || '|' || e.slot_date || '|' || e.machine || '|' || e.first_hour,
           null, null, null,
           e.room_code, e.slot_date, e.first_hour, e.hours, e.machine
      from today, public.sheet_entries(today.d - 1, today.d) e
  )
  select x.kind, x.booking_id, x.slot_key, x.user_id, x.email, x.locale,
         x.room_code, x.slot_date, x.first_hour, x.hours, x.machine
    from slots x
   cross join s
   where now() >= public.slot_start(x.slot_date, x.first_hour) + make_interval(hours => x.hours) + s.after
     and now() < public.slot_start(x.slot_date, x.first_hour) + make_interval(hours => x.hours) + s.after + interval '1 hour'
     and not exists (
       select 1 from public.drying_sessions d
        where d.room_code = x.room_code
          and d.started_at >= public.slot_start(x.slot_date, x.first_hour)
     )
     and not exists (
       select 1 from public.notification_dispatches n
        where n.kind = x.kind
          and (n.booking_id = x.booking_id or n.slot_key = x.slot_key)
     );
$$;

-- Reminder records without a session or booking follow the history retention.
create or replace function public.purge_old_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with retention as (
    select make_interval(days => s.session_retention_days) as keep from public.settings s
  ),
  sessions as (
    delete from public.drying_sessions d
     where d.collected_at is not null
       and d.collected_at < now() - (select keep from retention)
    returning 1
  ),
  bookings as (
    delete from public.bookings b
     where b.slot_date < ((now() - (select keep from retention)) at time zone 'Europe/Warsaw')::date
    returning 1
  ),
  sheet_reminders as (
    delete from public.notification_dispatches n
     where n.kind like 'sheet_%'
       and n.created_at < now() - (select keep from retention)
    returning 1
  ),
  sync_runs as (
    delete from public.sheet_sync_runs r
     where r.started_at < now() - interval '7 days'
    returning 1
  )
  select ((select count(*) from sessions) + (select count(*) from bookings))::integer;
$$;

revoke execute on function public.claim_sheet_dispatch(text, text), public.after_wash_due()
  from public, anon, authenticated;
grant execute on function public.claim_sheet_dispatch(text, text), public.after_wash_due() to service_role;
