-- "Pranie zabrane" needs a photo of the rack after taking the laundry: it is
-- the evidence when someone reports "pranie dalej wisi". The room and
-- "already closed" checks keep their priority, then the photo is required.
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
  if collect_drying.photo_path is null then
    raise exception 'Zrób zdjęcie suszarki po zabraniu prania' using errcode = '22023';
  end if;
  update public.drying_sessions
     set collected_at = now(), collected_by = me.id, collected_photo_path = collect_drying.photo_path
   where id = s.id;
end;
$$;

-- Privacy rules versions: a date, optionally with a sequence number for a
-- second change on the same day ("2026-10-17.2").
create or replace function public.accept_privacy(version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if accept_privacy.version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]{1,2})?$' then
    raise exception 'Nieznana wersja zasad' using errcode = '22023';
  end if;
  update public.profiles p
     set privacy_version = accept_privacy.version, privacy_accepted_at = now()
   where p.id = me.id;
end;
$$;
