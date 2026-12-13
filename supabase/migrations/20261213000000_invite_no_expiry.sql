-- Links for a printed QR code: up to 730 days, or with no end date. An empty
-- expires_at means the link works until an admin turns it off (or it is used up).
alter table public.invites alter column expires_at drop not null;
comment on column public.invites.expires_at is 'Null: no end date, works until turned off.';

-- The link with this token, if it works (not off, not expired, not used up).
create or replace function public.working_invite(token text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from public.invites i
   where $1 ~ '^[A-Za-z0-9_-]{16,64}$'
     and i.token = $1
     and i.disabled_at is null
     and (i.expires_at is null or i.expires_at > now())
     and (i.max_uses is null or i.uses < i.max_uses);
$$;

-- As in 20261126030000_device_accounts, with links that have no end date.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := lower(new.email);
  link_token text := new.raw_user_meta_data ->> 'invite';
  chosen_room text := new.raw_user_meta_data ->> 'room';
  invite uuid;
begin
  if coalesce(new.is_anonymous, false) then
    select i.id into invite
      from public.invites i
     where link_token ~ '^[A-Za-z0-9_-]{16,64}$'
       and i.token = link_token
       and i.disabled_at is null
       and (i.expires_at is null or i.expires_at > now())
       and (i.max_uses is null or i.uses < i.max_uses)
       for update;
    if invite is null or not exists (select 1 from public.rooms r where r.code = chosen_room and r.active) then
      raise exception 'Potrzebny jest link z grupy akademika.' using errcode = '42501';
    end if;
    update public.invites set uses = uses + 1 where id = invite;
    insert into public.profiles (id, email, role, invite_id, room_code, room_joined_at)
    values (new.id, null, 'resident', invite, chosen_room, now());
    insert into public.room_changes (user_id, old_room, new_room, changed_by, by_admin)
    values (new.id, null, chosen_room, new.id, false);
    update auth.users set raw_user_meta_data = raw_user_meta_data - 'invite' where id = new.id;
    return new;
  end if;

  insert into public.profiles (id, email, role)
  values (
    new.id,
    addr,
    case
      when exists (select 1 from public.admin_emails a where a.email = addr)
        then 'admin'::public.user_role
      else 'resident'::public.user_role
    end
  );
  return new;
end;
$$;

-- No end date only when asked for by name: empty days alone stay an error.
drop function public.create_invite(integer, integer);
create function public.create_invite(
  days integer default 7,
  max_uses integer default null,
  no_expiry boolean default false
)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  created public.invites;
  ends timestamptz;
begin
  if me.role <> 'admin' then
    raise exception 'Tylko dla admina' using errcode = '42501';
  end if;
  if create_invite.no_expiry is not true then
    if create_invite.days is null or create_invite.days not between 1 and 730 then
      raise exception 'Link może być ważny od 1 do 730 dni.' using errcode = '22023';
    end if;
    ends := now() + make_interval(days => create_invite.days);
  end if;
  if create_invite.max_uses is not null and create_invite.max_uses not between 1 and 1000 then
    raise exception 'Limit użyć: od 1 do 1000.' using errcode = '22023';
  end if;
  insert into public.invites (created_by, expires_at, max_uses)
  values (me.id, ends, create_invite.max_uses)
  returning * into created;
  return created;
end;
$$;

revoke execute on function public.create_invite(integer, integer, boolean) from public, anon;
grant execute on function public.create_invite(integer, integer, boolean) to authenticated, service_role;
