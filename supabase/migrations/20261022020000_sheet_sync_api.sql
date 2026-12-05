-- The sheet sync reads through the Google Sheets API (current at once, unlike
-- the public CSV export), so it runs every 30 seconds:
--   * a run is skipped while the previous one is still in progress (one that
--     has not finished within 2 minutes counts as stuck), besides the minimum
--     interval the function asks for;
--   * live bookings are compared with the sheet once they were confirmed at
--     least a minute before the read (was 10 minutes for the export's delay);
--   * runs are kept for 7 days.

select cron.alter_job((select jobid from cron.job where jobname = 'sync-sheet'), schedule => '30 seconds');

create or replace function public.claim_sheet_sync(min_interval_seconds integer default 20)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('pralnia.sheet_sync'));
  if exists (
    select 1 from public.sheet_sync_runs r
     where r.started_at > clock_timestamp() - make_interval(secs => min_interval_seconds)
        or (r.finished_at is null and r.started_at > clock_timestamp() - interval '2 minutes')
  ) then
    return null;
  end if;
  insert into public.sheet_sync_runs (started_at, status, error)
  values (clock_timestamp(), 'error', 'w toku')
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.reconcile_bookings(read_at timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  ended integer;
begin
  -- Only bookings confirmed before the sheet was read (a minute of margin for
  -- the clocks of the function and the database): a booking written after the
  -- read must not look removed. Only days and machines the sheet still has.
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
       and b.confirmed_at < reconcile_bookings.read_at - interval '1 minute'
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

-- Sync runs follow a 7-day retention (every 30 seconds adds up).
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
  ),
  sync_runs as (
    delete from public.sheet_sync_runs r
     where r.started_at < now() - interval '7 days'
    returning 1
  )
  select ((select count(*) from sessions) + (select count(*) from bookings))::integer;
$$;
