-- Notifications fixed after the review of 29.10:
--   * Blocks: a room's hours in a row on one day (bookings made in the app and
--     entries made by hand in the sheet, one or more machines) get one reminder
--     before they start and "Pranie już wywieszone?" after they end. The log keeps
--     the room, the day and the hours sent, so adding or removing an hour later
--     does not send the same reminder again.
--   * "Pranie już wywieszone?" right after the block ends, then every few minutes,
--     a few times at most, until the room hangs its laundry.
--   * Recipients: everyone in the room who sees the booking (the bookings mode,
--     in the room since before an app booking was made); the fallback email only
--     to the people who booked. Nothing at all with bookings switched off.
--   * Booking changes reach only the people who see the booking; at night only
--     when the slot starts before the quiet hours end.
--   * Fallback emails about collecting laundry are limited per person and per laundry.
--   * Nothing is marked as sent when there is nobody to send it to.
--   * The "Nastawiam pranie" links are gone.
--   * The booking table shows which room took a slot (as in the public sheet).

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

alter table public.settings
  drop constraint settings_wash_links_check,
  drop column wash_url,
  drop column wash_help_url,
  drop column wash_help_url_en,
  drop column wash_url_machine_1,
  drop column wash_url_machine_2,
  drop column wash_url_machine_3,
  drop column wash_url_machine_4;

alter table public.settings drop constraint settings_after_wash_check;
alter table public.settings
  alter column after_wash_minutes set default 0,
  -- 0 = right after the block ends.
  add constraint settings_after_wash_check check (after_wash_minutes between 0 and 180),
  add column after_wash_repeat_minutes integer not null default 10
    constraint settings_after_wash_repeat_check check (after_wash_repeat_minutes between 1 and 120),
  -- How many "Pranie już wywieszone?" at most, the first one included.
  add column after_wash_max integer not null default 3
    constraint settings_after_wash_max_check check (after_wash_max between 1 and 10),
  -- Fallback emails about collecting laundry: at most one per person this often (null = no gap) ...
  add column reminder_mail_gap_minutes integer default 360
    constraint settings_reminder_mail_gap_check check (reminder_mail_gap_minutes between 1 and 10080),
  -- ... and at most this many per laundry (null = no limit).
  add column reminder_mail_max integer default 3
    constraint settings_reminder_mail_max_check check (reminder_mail_max between 1 and 50);

-- The old default (10 minutes) becomes "right after the block"; a value set by hand stays.
update public.settings set after_wash_minutes = 0 where after_wash_minutes = 10;

grant update (after_wash_repeat_minutes, after_wash_max, reminder_mail_gap_minutes, reminder_mail_max)
  on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- Dispatch log: blocks
-- ---------------------------------------------------------------------------

alter table public.notification_dispatches
  add column room_code text,
  add column block_date date,
  add column block_first smallint,
  -- First hour after the block (exclusive).
  add column block_end smallint;

alter table public.notification_dispatches drop constraint notification_dispatches_kind_check;
alter table public.notification_dispatches drop constraint notification_dispatches_target_check;
alter table public.notification_dispatches
  add constraint notification_dispatches_kind_check
    check (kind in ('reminder', 'escalation', 'report', 'booking_reminder', 'booking_changed', 'booking_after',
                    'sheet_reminder', 'sheet_after', 'block_before', 'block_after')),
  add constraint notification_dispatches_target_check check (
    case
      when kind = 'report' then report_id is not null and session_id is null and booking_id is null and slot_key is null
      when kind like 'sheet_%' then slot_key is not null and session_id is null and report_id is null and booking_id is null
      when kind like 'block_%' then room_code is not null and block_date is not null and block_first is not null
        and block_end > block_first and session_id is null and report_id is null and booking_id is null and slot_key is null
      when kind like 'booking_%' then booking_id is not null and session_id is null and report_id is null and slot_key is null
      else session_id is not null and report_id is null and booking_id is null and slot_key is null
    end
  );

create index notification_dispatches_block_idx
  on public.notification_dispatches (room_code, block_date, kind) where room_code is not null;

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------

-- A room's hours in a row on one day: active bookings made in the app and the
-- room's entries in the sheet (without the hours of its own app bookings), on
-- any machines. 14-15 on machine 1 and 15-16 on machine 3 make one block 14-16.
create function public.room_blocks(from_date date, to_date date)
returns table (
  room_code text, slot_date date, first_hour smallint, end_hour smallint,
  machines smallint[], booking_ids uuid[], has_sheet boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with hours as (
    select b.room_code, b.slot_date, h.hour::smallint as hour, b.machine, b.id as booking_id, false as from_sheet
      from public.bookings b
     cross join lateral generate_series(b.first_hour, b.first_hour + b.hours - 1) as h(hour)
     where b.status = 'active'
       and b.slot_date between room_blocks.from_date and room_blocks.to_date
    union all
    select x.room_code, x.slot_date, x.hour, x.machine, null, true
      from public.schedule_slots x
     where x.status = 'ok'
       and x.room_code is not null
       and x.slot_date between room_blocks.from_date and room_blocks.to_date
       and not exists (
         select 1 from public.bookings b
          where b.room_code = x.room_code and b.slot_date = x.slot_date and b.machine = x.machine
            and b.status in ('pending', 'active')
            and x.hour between b.first_hour and b.first_hour + b.hours - 1
       )
  ),
  runs as (
    select d.room_code, d.slot_date, d.hour,
           d.hour - row_number() over (partition by d.room_code, d.slot_date order by d.hour) as run
      from (select distinct h.room_code, h.slot_date, h.hour from hours h) d
  ),
  blocks as (
    select r.room_code, r.slot_date, min(r.hour)::smallint as first_hour, (max(r.hour) + 1)::smallint as end_hour
      from runs r
     group by r.room_code, r.slot_date, r.run
  )
  select bl.room_code, bl.slot_date, bl.first_hour, bl.end_hour,
         array_agg(distinct h.machine order by h.machine),
         coalesce(array_agg(distinct h.booking_id) filter (where h.booking_id is not null), '{}'),
         bool_or(h.from_sheet)
    from blocks bl
    join hours h on h.room_code = bl.room_code and h.slot_date = bl.slot_date
                and h.hour >= bl.first_hour and h.hour < bl.end_hour
   group by bl.room_code, bl.slot_date, bl.first_hour, bl.end_hour
   order by bl.slot_date, bl.first_hour, bl.room_code;
$$;

-- Who is told about a block: residents of the room with access who see bookings
-- (bookings mode) and see the block (an entry from the sheet: everyone in the
-- room; a booking made in the app: in the room since before it was made).
-- `mail_ok`: one of the people who booked in the app (the only ones who get
-- the fallback email).
create function public.block_recipients(room_code text, has_sheet boolean, booking_ids uuid[])
returns table (user_id uuid, email text, locale text, mail_ok boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.locale,
         exists (select 1 from public.bookings b where b.id = any (block_recipients.booking_ids) and b.created_by = p.id)
    from public.profiles p
   cross join public.settings s
   where p.room_code = block_recipients.room_code
     and public.email_has_access(p.email)
     and (s.bookings_mode = 'on' or (s.bookings_mode = 'admins' and p.role = 'admin'))
     and (
       block_recipients.has_sheet
       or exists (
         select 1 from public.bookings b
          where b.id = any (block_recipients.booking_ids)
            and p.room_joined_at is not null and b.created_at >= p.room_joined_at
       )
     );
$$;

-- How many notifications of this kind the block already got: the highest `seq`
-- sent for any block of the room that day overlapping these hours, plus one
-- (0 = none yet). Notifications of the old kinds (one booking or one sheet
-- entry) from the last two days count as the first one.
create function public.block_next_seq(
  kind text, room_code text, slot_date date, first_hour smallint, end_hour smallint, booking_ids uuid[]
)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    coalesce((
      select max(n.seq) + 1 from public.notification_dispatches n
       where n.kind = block_next_seq.kind
         and n.room_code = block_next_seq.room_code
         and n.block_date = block_next_seq.slot_date
         and n.block_first < block_next_seq.end_hour
         and n.block_end > block_next_seq.first_hour
    ), 0),
    case when exists (
      select 1 from public.notification_dispatches n
       where n.created_at > now() - interval '2 days'
         and (
           (n.kind = case block_next_seq.kind when 'block_before' then 'booking_reminder' else 'booking_after' end
             and n.booking_id = any (block_next_seq.booking_ids))
           or (n.kind = case block_next_seq.kind when 'block_before' then 'sheet_reminder' else 'sheet_after' end
             and split_part(n.slot_key, '|', 1) = block_next_seq.room_code
             and split_part(n.slot_key, '|', 2) = block_next_seq.slot_date::text
             and split_part(n.slot_key, '|', 4)::integer >= block_next_seq.first_hour
             and split_part(n.slot_key, '|', 4)::integer < block_next_seq.end_hour)
         )
    ) then 1 else 0 end
  );
$$;

-- When the last notification of this kind went out for the block (or null).
create function public.block_last_sent(kind text, room_code text, slot_date date, first_hour smallint, end_hour smallint)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(n.created_at) from public.notification_dispatches n
   where n.kind = block_last_sent.kind
     and n.room_code = block_last_sent.room_code
     and n.block_date = block_last_sent.slot_date
     and n.block_first < block_last_sent.end_hour
     and n.block_end > block_last_sent.first_hour;
$$;

-- Blocks starting within `booking_reminder_minutes` that were not reminded of yet.
create function public.block_reminders_due()
returns table (
  room_code text, slot_date date, first_hour smallint, end_hour smallint,
  machines smallint[], booking_ids uuid[], has_sheet boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with today as (select (now() at time zone 'Europe/Warsaw')::date as d)
  select r.room_code, r.slot_date, r.first_hour, r.end_hour, r.machines, r.booking_ids, r.has_sheet
    from public.settings s
   cross join today
   cross join lateral public.room_blocks(today.d, today.d + 2) r
   where s.booking_reminder_minutes is not null
     and s.bookings_mode <> 'off'
     and now() >= public.slot_start(r.slot_date, r.first_hour) - make_interval(mins => s.booking_reminder_minutes)
     and now() < public.slot_start(r.slot_date, r.first_hour)
     and public.block_next_seq('block_before', r.room_code, r.slot_date, r.first_hour, r.end_hour, r.booking_ids) = 0;
$$;

-- Blocks that ended: "Pranie już wywieszone?" number `seq` (0, 1, ...) is due
-- `after_wash_minutes + seq * after_wash_repeat_minutes` after the end, at least
-- `after_wash_repeat_minutes` after the previous one, within an hour, fewer than
-- `after_wash_max` in all, and only while the room has not hung laundry since
-- the block began.
create function public.block_after_due()
returns table (
  room_code text, slot_date date, first_hour smallint, end_hour smallint,
  machines smallint[], booking_ids uuid[], has_sheet boolean, seq integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select x.after_wash_minutes, x.after_wash_repeat_minutes, x.after_wash_max
      from public.settings x
     where x.after_wash_minutes is not null and x.bookings_mode <> 'off'
  ),
  today as (select (now() at time zone 'Europe/Warsaw')::date as d),
  blocks as (
    select r.*,
           public.slot_start(r.slot_date, r.first_hour) as starts,
           public.slot_start(r.slot_date, r.first_hour) + make_interval(hours => r.end_hour - r.first_hour) as ends,
           public.block_next_seq('block_after', r.room_code, r.slot_date, r.first_hour, r.end_hour, r.booking_ids) as next_seq,
           public.block_last_sent('block_after', r.room_code, r.slot_date, r.first_hour, r.end_hour) as last_sent
      from today
     cross join lateral public.room_blocks(today.d - 1, today.d) r
  )
  select b.room_code, b.slot_date, b.first_hour, b.end_hour, b.machines, b.booking_ids, b.has_sheet, b.next_seq
    from blocks b
   cross join s
   where b.next_seq < s.after_wash_max
     and now() >= b.ends + make_interval(mins => s.after_wash_minutes + b.next_seq * s.after_wash_repeat_minutes)
     and now() < b.ends + make_interval(mins => s.after_wash_minutes + b.next_seq * s.after_wash_repeat_minutes)
                + interval '1 hour'
     and (b.last_sent is null or now() >= b.last_sent + make_interval(mins => s.after_wash_repeat_minutes))
     and not exists (
       select 1 from public.drying_sessions d
        where d.room_code = b.room_code and d.started_at >= b.starts
     );
$$;

-- Claims notification `seq` of a block once (overlapping runs of the reminders
-- function wait for each other), and only when someone will get it.
create function public.claim_block_dispatch(
  kind text, room_code text, slot_date date, first_hour smallint, end_hour smallint,
  seq integer, has_sheet boolean, booking_ids uuid[]
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  if claim_block_dispatch.kind not in ('block_before', 'block_after') then
    raise exception 'Nieznany rodzaj powiadomienia' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(
    hashtext('block|' || claim_block_dispatch.kind || '|' || claim_block_dispatch.room_code || '|' || claim_block_dispatch.slot_date)
  );
  if public.block_next_seq(claim_block_dispatch.kind, claim_block_dispatch.room_code, claim_block_dispatch.slot_date,
                           claim_block_dispatch.first_hour, claim_block_dispatch.end_hour,
                           claim_block_dispatch.booking_ids) <> claim_block_dispatch.seq then
    return null;
  end if;
  if not exists (
    select 1 from public.block_recipients(claim_block_dispatch.room_code, claim_block_dispatch.has_sheet,
                                          claim_block_dispatch.booking_ids)
  ) then
    return null;
  end if;
  insert into public.notification_dispatches (kind, room_code, block_date, block_first, block_end, seq)
  values (claim_block_dispatch.kind, claim_block_dispatch.room_code, claim_block_dispatch.slot_date,
          claim_block_dispatch.first_hour, claim_block_dispatch.end_hour, claim_block_dispatch.seq)
  returning id into new_id;
  return new_id;
end;
$$;

-- The old per booking and per sheet entry reminders.
drop function public.booking_reminders_due();
drop function public.sheet_reminders_due();
drop function public.after_wash_due();
drop function public.claim_sheet_dispatch(text);
drop function public.claim_sheet_dispatch(text, text);
drop function public.booking_room_recipients(text);
drop function public.room_recipients(text);

-- ---------------------------------------------------------------------------
-- Booking changes
-- ---------------------------------------------------------------------------

-- Who sees a booking: residents of its room with access who see bookings and
-- were in the room before it was made.
create function public.booking_change_recipients(booking_id uuid)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.locale
    from public.bookings b
    join public.profiles p on p.room_code = b.room_code
   cross join public.settings s
   where b.id = booking_change_recipients.booking_id
     and public.email_has_access(p.email)
     and (s.bookings_mode = 'on' or (s.bookings_mode = 'admins' and p.role = 'admin'))
     and p.room_joined_at is not null and b.created_at >= p.room_joined_at;
$$;

-- Bookings the sheet changed or an admin removed, not told yet. With bookings
-- switched off nothing. `quiet_until` (during the quiet hours, when they end):
-- only bookings starting before then; the rest wait for the morning.
drop function public.booking_changes_to_notify();
create function public.booking_changes_to_notify(quiet_until timestamptz default null)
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
   cross join public.settings s
   where s.bookings_mode <> 'off'
     and b.status in ('conflict', 'removed_in_sheet', 'deleted')
     and b.ended_at > now() - interval '1 day'
     and public.slot_start(b.slot_date, b.first_hour) > now()
     and (booking_changes_to_notify.quiet_until is null
          or public.slot_start(b.slot_date, b.first_hour) < booking_changes_to_notify.quiet_until)
     and not exists (
       select 1 from public.notification_dispatches d where d.booking_id = b.id and d.kind = 'booking_changed'
     );
$$;

-- Claims a booking change once, and only when someone will get it (the room,
-- or admins about a change made in the sheet).
create or replace function public.claim_booking_dispatch(kind text, booking_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
  b public.bookings;
begin
  select * into b from public.bookings x where x.id = claim_booking_dispatch.booking_id;
  if claim_booking_dispatch.kind = 'booking_changed' and not (
    exists (select 1 from public.booking_change_recipients(claim_booking_dispatch.booking_id))
    or (b.status in ('conflict', 'removed_in_sheet') and exists (select 1 from public.admin_recipients()))
  ) then
    return null;
  end if;
  insert into public.notification_dispatches (kind, booking_id, seq)
  values (claim_booking_dispatch.kind, claim_booking_dispatch.booking_id, 0)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Collecting laundry: nothing claimed without recipients; fewer emails
-- ---------------------------------------------------------------------------

create or replace function public.claim_dispatch(kind text, session_id uuid, report_id uuid, seq integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  if claim_dispatch.kind = 'reminder'
     and not exists (select 1 from public.session_recipients(claim_dispatch.session_id)) then
    return null;
  end if;
  if claim_dispatch.kind in ('escalation', 'report') and not exists (select 1 from public.admin_recipients()) then
    return null;
  end if;
  insert into public.notification_dispatches (kind, session_id, report_id, seq)
  values (claim_dispatch.kind, claim_dispatch.session_id, claim_dispatch.report_id, claim_dispatch.seq)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

-- May this person get a fallback email about collecting this laundry? At most
-- one such email every `reminder_mail_gap_minutes` and `reminder_mail_max` per laundry.
create function public.may_email_reminder(user_id uuid, session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with sent as (
    select d.created_at, n.session_id
      from public.notification_deliveries d
      join public.notification_dispatches n on n.id = d.dispatch_id
     where d.user_id = may_email_reminder.user_id
       and d.channel = 'email' and d.status = 'sent' and n.kind = 'reminder'
  )
  select (s.reminder_mail_max is null
          or (select count(*) from sent where sent.session_id = may_email_reminder.session_id) < s.reminder_mail_max)
     and (s.reminder_mail_gap_minutes is null
          or not exists (select 1 from sent where sent.created_at > now() - make_interval(mins => s.reminder_mail_gap_minutes)))
    from public.settings s;
$$;

-- ---------------------------------------------------------------------------
-- Booking table: which room took a slot
-- ---------------------------------------------------------------------------

-- `label`: the room as in the sheet. A matched room or a booking made in the app:
-- its code; an unclear entry or a segment: the normalized entry ("103B1", "405");
-- an entry without digits: nothing (just "zajęte").
drop function public.booking_grid(date, date);
create function public.booking_grid(from_date date, to_date date)
returns table (slot_date date, hour smallint, machine smallint, mine boolean, label text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  return query
    select x.slot_date, x.hour, x.machine, coalesce(x.room_code = me.room_code, false),
           case when x.status = 'ok' then x.room_code
                when x.status in ('unknown', 'ambiguous', 'segment') then left(x.normalized_value, 8)
           end
      from public.schedule_slots x
     where x.slot_date between booking_grid.from_date and booking_grid.to_date
    union
    select b.slot_date, h.hour::smallint, b.machine, b.room_code = me.room_code, b.room_code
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

revoke execute on function public.booking_grid(date, date) from public, anon;
grant execute on function public.booking_grid(date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Retention: block notifications follow the history retention too
-- ---------------------------------------------------------------------------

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
  slot_notifications as (
    delete from public.notification_dispatches n
     where (n.kind like 'sheet_%' or n.kind like 'block_%')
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

revoke execute on function
  public.room_blocks(date, date), public.block_recipients(text, boolean, uuid[]),
  public.block_next_seq(text, text, date, smallint, smallint, uuid[]),
  public.block_last_sent(text, text, date, smallint, smallint),
  public.block_reminders_due(), public.block_after_due(),
  public.claim_block_dispatch(text, text, date, smallint, smallint, integer, boolean, uuid[]),
  public.booking_change_recipients(uuid), public.booking_changes_to_notify(timestamptz),
  public.may_email_reminder(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.room_blocks(date, date), public.block_recipients(text, boolean, uuid[]),
  public.block_next_seq(text, text, date, smallint, smallint, uuid[]),
  public.block_last_sent(text, text, date, smallint, smallint),
  public.block_reminders_due(), public.block_after_due(),
  public.claim_block_dispatch(text, text, date, smallint, smallint, integer, boolean, uuid[]),
  public.booking_change_recipients(uuid), public.booking_changes_to_notify(timestamptz),
  public.may_email_reminder(uuid, uuid)
  to service_role;
