-- Tighten the 24 h room-change limit: only the very first room of an account
-- is free (no earlier entry in room_changes), and residents cannot clear their
-- own room (setting NULL and picking again would otherwise reset the limit).

create or replace function public.track_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_is_admin boolean := coalesce(public.is_admin(), false);
  self_service boolean;
  first_choice boolean;
  next_allowed timestamptz;
begin
  if new.room_code is not distinct from old.room_code then
    return new;
  end if;

  -- Changes by SQL / the service role (no auth.uid()) or by an admin are not limited.
  self_service := actor is not null and actor = new.id and not actor_is_admin;

  if self_service then
    if new.room_code is null then
      raise exception 'Pokoju nie można usunąć – wybierz inny albo napisz do administratora.'
        using errcode = 'P0001';
    end if;
    first_choice := not exists (select 1 from public.room_changes c where c.user_id = new.id);
    if not first_choice then
      if old.room_changed_at is not null and old.room_changed_at > now() - interval '24 hours' then
        next_allowed := old.room_changed_at + interval '24 hours';
        raise exception 'Pokój można zmienić raz na 24 h. Następna zmiana: %.',
          to_char(next_allowed at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI')
          using errcode = 'P0001';
      end if;
      new.room_changed_at := now();
    end if;
  end if;

  new.room_joined_at := case when new.room_code is null then null else now() end;

  insert into public.room_changes (user_id, old_room, new_room, changed_by, by_admin)
  values (new.id, old.room_code, new.room_code, actor, actor is not null and actor_is_admin and actor <> new.id);
  return new;
end;
$$;
