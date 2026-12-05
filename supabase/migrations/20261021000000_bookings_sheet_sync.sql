-- Bookings and the 5-minute sheet sync, and notifications about bookings.
--   * apply_schedule also stores what the sheet offers (schedule_columns) and
--     compares live bookings with the sheet: an entry changed by hand ends the
--     booking as "conflict", an entry removed by hand as "removed_in_sheet".
--     The old three-argument call keeps working (defaults), so the database
--     can be updated before the function.
--   * The reminders function tells the person who booked shortly before their
--     slot, and tells the room (and admins) when the sheet changed a booking
--     or an admin removed it.

-- ---------------------------------------------------------------------------
-- Sync
-- ---------------------------------------------------------------------------

-- Live bookings the sheet no longer shows as written: an entry changed by
-- hand ends the booking as "conflict", one removed as "removed_in_sheet".
-- Called by apply_schedule and, when the sheet did not change, by the sync
-- itself (`read_at`: when the sheet was read).
create function public.reconcile_bookings(read_at timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  ended integer;
begin
  -- Only bookings written well before the sheet was read: Google's CSV export
  -- can lag behind a write by a few minutes, and a fresh booking must not look
  -- removed. Only days and machines the sheet still has.
  with checked as (
    select b.id,
           count(*) filter (where x.status = 'ok' and x.room_code = b.room_code) as ours,
           string_agg(x.raw_value, ', ' order by h.hour)
             filter (where x.slot_date is not null and not (x.status = 'ok' and x.room_code = b.room_code)) as others
      from public.bookings b
     cross join lateral generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
      left join public.schedule_slots x
        on x.slot_date = b.slot_date and x.machine = b.machine and x.hour = h.hour
     where b.status = 'active'
       and exists (
         select 1 from public.schedule_columns c where c.slot_date = b.slot_date and c.machine = b.machine
       )
       and b.slot_date >= (now() at time zone 'Europe/Warsaw')::date
       and b.confirmed_at < reconcile_bookings.read_at - interval '10 minutes'
     group by b.id, b.hours
    having count(*) filter (where x.status = 'ok' and x.room_code = b.room_code) < b.hours
  )
  update public.bookings b
     set status = case when c.others is not null then 'conflict' else 'removed_in_sheet' end,
         ended_at = now(),
         detail = left(case when c.others is not null then 'W arkuszu: ' || c.others
                            else 'Wpis zniknął z arkusza.' end, 300)
    from checked c
   where b.id = c.id;
  get diagnostics ended = row_count;
  return ended;
end;
$$;

drop function public.apply_schedule(jsonb, jsonb, date[]);

create function public.apply_schedule(
  slots jsonb,
  issues jsonb,
  dates date[],
  columns jsonb default null,
  read_at timestamptz default null
)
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

  update public.sheet_issues i
     set resolution = 'auto', resolved_at = now(), resolved_by = null
   where i.resolved_at is null
     and not exists (
       select 1 from jsonb_to_recordset(issues) as x(normalized_value text)
        where x.normalized_value = i.normalized_value
     );

  -- What can be booked: the days of this sync, as the sheet has them now.
  if apply_schedule.columns is not null then
    delete from public.schedule_columns c where c.slot_date = any (dates);
    insert into public.schedule_columns (slot_date, machine, first_hour, last_hour, sheet_tab, synced_at)
    select x.slot_date, x.machine, x.first_hour, x.last_hour, x.sheet_tab, now()
      from jsonb_to_recordset(apply_schedule.columns) as x(
        slot_date date, machine smallint, first_hour smallint, last_hour smallint, sheet_tab text
      )
    on conflict (slot_date, machine) do update
      set first_hour = excluded.first_hour, last_hour = excluded.last_hour,
          sheet_tab = excluded.sheet_tab, synced_at = excluded.synced_at;
  end if;

  if apply_schedule.read_at is not null then
    perform public.reconcile_bookings(apply_schedule.read_at);
  end if;
  return changed;
end;
$$;

revoke execute on function public.apply_schedule(jsonb, jsonb, date[], jsonb, timestamptz), public.reconcile_bookings(timestamptz)
  from public, anon, authenticated;
grant execute on function public.apply_schedule(jsonb, jsonb, date[], jsonb, timestamptz), public.reconcile_bookings(timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

alter table public.notification_dispatches
  add column booking_id uuid references public.bookings (id) on delete cascade;

alter table public.notification_dispatches drop constraint notification_dispatches_kind_check;
alter table public.notification_dispatches drop constraint notification_dispatches_check;
alter table public.notification_dispatches drop constraint notification_dispatches_check1;
alter table public.notification_dispatches
  add constraint notification_dispatches_kind_check
    check (kind in ('reminder', 'escalation', 'report', 'booking_reminder', 'booking_changed')),
  add constraint notification_dispatches_target_check check (
    case
      when kind = 'report' then report_id is not null and session_id is null and booking_id is null
      when kind like 'booking_%' then booking_id is not null and session_id is null and report_id is null
      else session_id is not null and report_id is null and booking_id is null
    end
  );

create unique index notification_dispatches_booking_uq
  on public.notification_dispatches (booking_id, kind) where booking_id is not null;

create function public.claim_booking_dispatch(kind text, booking_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  insert into public.notification_dispatches (kind, booking_id, seq)
  values (claim_booking_dispatch.kind, claim_booking_dispatch.booking_id, 0)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

-- Bookings starting within the reminder time, for the person who booked.
create function public.booking_reminders_due()
returns table (
  booking_id uuid, user_id uuid, email text, locale text,
  room_code text, slot_date date, first_hour smallint, hours smallint, machine smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, p.id, p.email, p.locale, b.room_code, b.slot_date, b.first_hour, b.hours, b.machine
    from public.bookings b
    join public.profiles p on p.id = b.created_by
   cross join public.settings s
   where b.status = 'active'
     and s.booking_reminder_minutes is not null
     and now() >= public.slot_start(b.slot_date, b.first_hour) - make_interval(mins => s.booking_reminder_minutes)
     and now() < public.slot_start(b.slot_date, b.first_hour)
     and public.email_has_access(p.email)
     and not exists (
       select 1 from public.notification_dispatches d where d.booking_id = b.id and d.kind = 'booking_reminder'
     );
$$;

-- Bookings the sheet or an admin ended in the last day that nobody was told about.
create function public.booking_changes_to_notify()
returns table (
  booking_id uuid, status text, detail text,
  room_code text, slot_date date, first_hour smallint, hours smallint, machine smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.status, b.detail, b.room_code, b.slot_date, b.first_hour, b.hours, b.machine
    from public.bookings b
   where b.status in ('conflict', 'removed_in_sheet', 'deleted')
     and b.ended_at > now() - interval '1 day'
     and public.slot_start(b.slot_date, b.first_hour) > now()
     and not exists (
       select 1 from public.notification_dispatches d where d.booking_id = b.id and d.kind = 'booking_changed'
     );
$$;

-- Everyone living in a room now, with their language.
create function public.room_recipients(room_code text)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.locale
    from public.profiles p
   where p.room_code = room_recipients.room_code
     and public.email_has_access(p.email);
$$;

revoke execute on function
  public.claim_booking_dispatch(text, uuid), public.booking_reminders_due(),
  public.booking_changes_to_notify(), public.room_recipients(text)
  from public, anon, authenticated;
grant execute on function
  public.claim_booking_dispatch(text, uuid), public.booking_reminders_due(),
  public.booking_changes_to_notify(), public.room_recipients(text)
  to service_role;
