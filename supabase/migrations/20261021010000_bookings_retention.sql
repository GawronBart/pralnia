-- Bookings follow the history retention (settings.session_retention_days,
-- 90 days by default), as the privacy policy says: purge_old_sessions, run by
-- the purge-photos function, now also deletes bookings whose day is that old
-- (their notifications go with them).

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
  )
  select ((select count(*) from sessions) + (select count(*) from bookings))::integer;
$$;
