-- A room's entries made by hand in the schedule sheet, shown in the app like
-- its own bookings and with a reminder before them.
--   * From the 5-minute sync (schedule_slots): no extra reads of the sheet.
--     Consecutive hours of a room on one machine make one entry; only entries
--     clearly for one room (status 'ok'), not the segment ones.
--   * Hours that a live app booking of the room covers are left out (the app
--     writes its bookings into schedule_slots too), so nothing shows twice.
--   * The reminder has no author: it goes by push to everyone in the room who
--     sees bookings in the app (bookings_mode), once per entry.

create function public.sheet_entries(from_date date, to_date date)
returns table (room_code text, slot_date date, first_hour smallint, hours smallint, machine smallint)
language sql
stable
security definer
set search_path = ''
as $$
  with own as (
    select x.room_code, x.slot_date, x.hour, x.machine
      from public.schedule_slots x
     where x.status = 'ok'
       and x.slot_date between sheet_entries.from_date and sheet_entries.to_date
       and not exists (
         select 1 from public.bookings b
          where b.room_code = x.room_code and b.slot_date = x.slot_date and b.machine = x.machine
            and b.status in ('pending', 'active')
            and x.hour between b.first_hour and b.first_hour + b.hours - 1
       )
  ),
  runs as (
    select o.*, o.hour - row_number() over (partition by o.room_code, o.slot_date, o.machine order by o.hour) as run
      from own o
  )
  select r.room_code, r.slot_date, min(r.hour)::smallint, count(*)::smallint, r.machine
    from runs r
   group by r.room_code, r.slot_date, r.machine, r.run
   order by r.slot_date, min(r.hour), r.machine;
$$;

-- For the home page and the booking screen: the caller's room's entries from a day on.
create function public.my_sheet_entries(from_date date)
returns table (slot_date date, first_hour smallint, hours smallint, machine smallint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  return query
    select e.slot_date, e.first_hour, e.hours, e.machine
      from public.sheet_entries(my_sheet_entries.from_date, 'infinity'::date) e
     where e.room_code = me.room_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reminders
-- ---------------------------------------------------------------------------

alter table public.notification_dispatches add column slot_key text;

alter table public.notification_dispatches drop constraint notification_dispatches_kind_check;
alter table public.notification_dispatches drop constraint notification_dispatches_target_check;
alter table public.notification_dispatches
  add constraint notification_dispatches_kind_check
    check (kind in ('reminder', 'escalation', 'report', 'booking_reminder', 'booking_changed', 'sheet_reminder')),
  add constraint notification_dispatches_target_check check (
    case
      when kind = 'report' then report_id is not null and session_id is null and booking_id is null and slot_key is null
      when kind = 'sheet_reminder' then slot_key is not null and session_id is null and report_id is null and booking_id is null
      when kind like 'booking_%' then booking_id is not null and session_id is null and report_id is null and slot_key is null
      else session_id is not null and report_id is null and booking_id is null and slot_key is null
    end
  );

create unique index notification_dispatches_slot_uq
  on public.notification_dispatches (slot_key, kind) where slot_key is not null;

-- "room|day|machine|first hour": one reminder per entry.
create function public.claim_sheet_dispatch(slot_key text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  insert into public.notification_dispatches (kind, slot_key, seq)
  values ('sheet_reminder', claim_sheet_dispatch.slot_key, 0)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

-- Entries starting within the reminder time, while bookings are shown to someone.
create function public.sheet_reminders_due()
returns table (
  slot_key text, room_code text, slot_date date, first_hour smallint, hours smallint, machine smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  with today as (select (now() at time zone 'Europe/Warsaw')::date as d)
  select e.room_code || '|' || e.slot_date || '|' || e.machine || '|' || e.first_hour,
         e.room_code, e.slot_date, e.first_hour, e.hours, e.machine
    from public.settings s
   cross join today
   cross join lateral public.sheet_entries(today.d, today.d + 1) e
   where s.booking_reminder_minutes is not null
     and s.bookings_mode <> 'off'
     and now() >= public.slot_start(e.slot_date, e.first_hour) - make_interval(mins => s.booking_reminder_minutes)
     and now() < public.slot_start(e.slot_date, e.first_hour)
     and not exists (
       select 1 from public.notification_dispatches d
        where d.kind = 'sheet_reminder'
          and d.slot_key = e.room_code || '|' || e.slot_date || '|' || e.machine || '|' || e.first_hour
     );
$$;

-- Everyone in a room who sees bookings in the app now ("admins" mode: admins only).
create function public.booking_room_recipients(room_code text)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.locale
    from public.profiles p
   cross join public.settings s
   where p.room_code = booking_room_recipients.room_code
     and public.email_has_access(p.email)
     and (s.bookings_mode = 'on' or (s.bookings_mode = 'admins' and p.role = 'admin'));
$$;

-- Reminder records without a session or booking follow the history retention too.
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
     where n.kind = 'sheet_reminder'
       and n.created_at < now() - (select keep from retention)
    returning 1
  )
  select ((select count(*) from sessions) + (select count(*) from bookings))::integer;
$$;

revoke execute on function
  public.sheet_entries(date, date), public.claim_sheet_dispatch(text),
  public.sheet_reminders_due(), public.booking_room_recipients(text)
  from public, anon, authenticated;
grant execute on function
  public.sheet_entries(date, date), public.claim_sheet_dispatch(text),
  public.sheet_reminders_due(), public.booking_room_recipients(text)
  to service_role;
revoke execute on function public.my_sheet_entries(date) from public, anon;
grant execute on function public.my_sheet_entries(date) to authenticated;
