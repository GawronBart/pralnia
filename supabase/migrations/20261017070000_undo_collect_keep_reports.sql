-- Security fix for "Cofnij": undoing must not settle "pranie dalej wisi"
-- reports. Before, close -> someone reports -> undo silently resolved the
-- report and the reporter could not report the entry again (one report per
-- person). Now an open report blocks the undo; only the admin (opiekun
-- suszarni) decides on reports.
create or replace function public.undo_collect(session_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  s public.drying_sessions;
begin
  select * into s from public.drying_sessions d where d.id = undo_collect.session_id for update;
  if s.id is null
     or s.room_code is distinct from me.room_code
     or me.room_joined_at is null
     or s.started_at < me.room_joined_at then
    raise exception 'Nie znaleziono wpisu' using errcode = 'P0002';
  end if;
  if s.collected_at is null then
    raise exception 'Ten wpis nie jest zamknięty' using errcode = '22023';
  end if;
  if s.collected_at < now() - interval '15 minutes' then
    raise exception 'Zamknięcie można cofnąć tylko przez 15 minut' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.still_hanging_reports r where r.session_id = s.id and r.resolved_at is null
  ) then
    raise exception 'Do tego wpisu jest zgłoszenie, decyzję podejmie opiekun suszarni'
      using errcode = '22023';
  end if;

  update public.drying_sessions
     set collected_at = null, collected_by = null, collected_photo_path = null
   where id = s.id;
  return s.collected_photo_path;
end;
$$;
