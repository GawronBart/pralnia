-- "Cofnij" after "Pranie zabrane": for 15 minutes (database clock) anyone from
-- the entry's room (the same rule as closing it) can put the laundry back on
-- the rack. The hanging time stays, so reminders go on from the original photo.
-- Returns the path of the empty-spot photo taken when closing, if any; the app
-- deletes that file from Storage.
create function public.undo_collect(session_id uuid)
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

  update public.drying_sessions
     set collected_at = null, collected_by = null, collected_photo_path = null
   where id = s.id;
  -- Reports "pranie dalej wisi" about this entry are settled: it hangs again.
  update public.still_hanging_reports r
     set resolved_at = now(), resolved_by = me.id, resolution = 'reopened'
   where r.session_id = s.id and r.resolved_at is null;
  return s.collected_photo_path;
end;
$$;

revoke execute on function public.undo_collect(uuid) from public, anon;
grant execute on function public.undo_collect(uuid) to authenticated;
