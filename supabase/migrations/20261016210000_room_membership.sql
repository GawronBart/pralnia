-- A room is chosen by the resident (no approval), so picking someone else's
-- room must not reveal or let them close laundry hung up before they joined:
--   * profiles.room_joined_at: residents only see / close entries started after it,
--   * residents may change their room once per 24 h (the first choice is free),
--     admins change anyone's room without a limit,
--   * every change is recorded in room_changes for the admin panel.

alter table public.profiles
  add column room_joined_at timestamptz,
  -- Last self-service change that counts towards the 24 h limit.
  add column room_changed_at timestamptz;

update public.profiles set room_joined_at = now() where room_code is not null;

create table public.room_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  old_room text,
  new_room text,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null,
  by_admin boolean not null
);

create index room_changes_changed_at_idx on public.room_changes (changed_at desc);

alter table public.room_changes enable row level security;
revoke all on public.room_changes from anon, authenticated;
grant select on public.room_changes to authenticated;
grant all on public.room_changes to service_role;

create policy room_changes_select_admin on public.room_changes
  for select to authenticated
  using ((select public.is_admin()));

-- Runs after ensure_room_active (trigger names sort alphabetically).
create function public.track_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_is_admin boolean := coalesce(public.is_admin(), false);
  self_service boolean;
  next_allowed timestamptz;
begin
  if new.room_code is not distinct from old.room_code then
    return new;
  end if;

  -- Changes by SQL / the service role (no auth.uid()) or by an admin are not limited.
  self_service := actor is not null and actor = new.id and not actor_is_admin;

  if self_service and old.room_code is not null then
    if old.room_changed_at is not null and old.room_changed_at > now() - interval '24 hours' then
      next_allowed := old.room_changed_at + interval '24 hours';
      raise exception 'Pokój można zmienić raz na 24 h. Następna zmiana: %.',
        to_char(next_allowed at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI')
        using errcode = 'P0001';
    end if;
    new.room_changed_at := now();
  end if;

  new.room_joined_at := case when new.room_code is null then null else now() end;

  insert into public.room_changes (user_id, old_room, new_room, changed_by, by_admin)
  values (new.id, old.room_code, new.room_code, actor, actor is not null and actor_is_admin and actor <> new.id);
  return new;
end;
$$;

create trigger profiles_track_room_change
before update of room_code on public.profiles
for each row execute function public.track_room_change();

-- Residents only see their room's entries that started after they joined it.
drop policy drying_sessions_select on public.drying_sessions;
create policy drying_sessions_select on public.drying_sessions
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and (
      (select public.is_admin())
      or exists (
        select 1 from public.profiles p
         where p.id = (select auth.uid())
           and p.room_code = drying_sessions.room_code
           and drying_sessions.started_at >= p.room_joined_at
      )
    )
  );

-- "Zabrałem pranie" follows the same rule.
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
