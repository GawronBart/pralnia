-- Stage 1: rooms, profiles, admin role, settings, signup domain restriction.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The only email domain allowed to sign up. Used by the auth hook and by the
-- profiles check constraint, so the rule lives in exactly one place.
create function public.is_allowed_email(email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(email) ~ '^[a-z0-9._%+-]+@student\.pg\.edu\.pl$', false);
$$;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rooms
-- ---------------------------------------------------------------------------

-- Codes are stored already normalized (see supabase/functions/_shared/rooms.ts);
-- the database only enforces the canonical format.
create table public.rooms (
  code text primary key check (code ~ '^[0-9]+[A-Z]?$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Raw spreadsheet values (after normalization) mapped to a room by an admin.
create table public.room_aliases (
  normalized_raw text primary key check (normalized_raw <> ''),
  room_code text not null references public.rooms (code) on update cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

-- ---------------------------------------------------------------------------
-- Profiles and roles
-- ---------------------------------------------------------------------------

create type public.user_role as enum ('resident', 'admin');

-- Emails that get the admin role (on signup, or immediately if already signed up).
create table public.admin_emails (
  email text primary key check (email = lower(email) and public.is_allowed_email(email)),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique check (email = lower(email) and public.is_allowed_email(email)),
  -- s123456@student.pg.edu.pl -> 123456; null for addresses without that pattern.
  index_no text generated always as (
    substring(email from '^s([0-9]+)@student\.pg\.edu\.pl$')
  ) stored,
  room_code text references public.rooms (code) on update cascade,
  role public.user_role not null default 'resident',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_room_code_idx on public.profiles (room_code);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- A room can only be chosen while it is active. Residents already assigned to
-- a room that gets deactivated keep it until they change it.
create function public.ensure_room_active()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.room_code is not null
     and (tg_op = 'INSERT' or new.room_code is distinct from old.room_code)
     and not exists (
       select 1 from public.rooms r where r.code = new.room_code and r.active
     ) then
    raise exception 'Pokój % nie istnieje lub jest nieaktywny', new.room_code
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger profiles_ensure_room_active
before insert or update of room_code on public.profiles
for each row execute function public.ensure_room_active();

-- Creates the profile for every new auth user. The check constraint on
-- profiles.email makes user creation fail for any other domain, even if the
-- auth hook were bypassed (e.g. a user created by hand in Studio).
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (
    new.id,
    lower(new.email),
    case
      when exists (select 1 from public.admin_emails a where a.email = lower(new.email))
        then 'admin'::public.user_role
      else 'resident'::public.user_role
    end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Keeps profiles.email in sync; an email change to another domain fails on the
-- profiles check constraint, which aborts the change in auth.users too.
create function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set email = lower(new.email),
         role = case
           when exists (select 1 from public.admin_emails a where a.email = lower(new.email))
             then 'admin'::public.user_role
           else 'resident'::public.user_role
         end
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
after update of email on auth.users
for each row
when (old.email is distinct from new.email)
execute function public.handle_user_email_change();

-- Adding or removing an admin email updates an existing profile right away.
create function public.sync_admin_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set role = 'admin' where email = new.email;
    return new;
  end if;
  update public.profiles set role = 'resident' where email = old.email;
  return old;
end;
$$;

create trigger admin_emails_sync_role
after insert or delete on public.admin_emails
for each row execute function public.sync_admin_role();

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- Settings (single row)
-- ---------------------------------------------------------------------------

-- Durations are stored in minutes so very short values can be used for local
-- testing; the admin panel shows them in hours.
create table public.settings (
  id boolean primary key default true check (id),
  daily_limit_hours integer not null default 3 check (daily_limit_hours between 1 and 18),
  first_reminder_minutes integer not null default 720 check (first_reminder_minutes > 0),
  -- Intervals between repeated reminders; the last one repeats until collected.
  repeat_interval_minutes integer[] not null default '{240,120,60}'
    check (
      cardinality(repeat_interval_minutes) between 1 and 10
      and 0 < all (repeat_interval_minutes)
    ),
  admin_escalation_minutes integer not null default 1440 check (admin_escalation_minutes > 0),
  -- No push notifications between these local (Europe/Warsaw) times.
  quiet_hours_start time not null default '23:00',
  quiet_hours_end time not null default '07:00',
  photo_retention_days integer not null default 7 check (photo_retention_days between 1 and 7),
  session_retention_days integer not null default 90 check (session_retention_days between 7 and 365),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.settings default values;

create trigger settings_set_updated_at
before update on public.settings
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Signup domain restriction (Auth hook: before_user_created)
-- ---------------------------------------------------------------------------

create function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if public.is_allowed_email(event -> 'user' ->> 'email') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Logowanie jest dostępne tylko dla adresów @student.pg.edu.pl.'
    )
  );
end;
$$;

grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant execute on function public.is_allowed_email(text) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;

-- ---------------------------------------------------------------------------
-- Privileges and row level security
-- ---------------------------------------------------------------------------

alter table public.rooms enable row level security;
alter table public.room_aliases enable row level security;
alter table public.admin_emails enable row level security;
alter table public.profiles enable row level security;
alter table public.settings enable row level security;

-- Nothing is readable without logging in.
revoke all on public.rooms, public.room_aliases, public.admin_emails,
  public.profiles, public.settings from anon;

revoke all on public.rooms, public.room_aliases, public.admin_emails,
  public.profiles, public.settings from authenticated;
grant select, insert, update on public.rooms to authenticated;
grant select, insert, update, delete on public.room_aliases to authenticated;
grant select on public.admin_emails to authenticated;
grant select on public.profiles to authenticated;
grant update (room_code) on public.profiles to authenticated;
grant select on public.settings to authenticated;
grant update (
  daily_limit_hours, first_reminder_minutes, repeat_interval_minutes,
  admin_escalation_minutes, quiet_hours_start, quiet_hours_end,
  photo_retention_days, session_retention_days, updated_by
) on public.settings to authenticated;

grant all on public.rooms, public.room_aliases, public.admin_emails,
  public.profiles, public.settings to service_role;

revoke execute on function public.is_admin() from anon, public;
grant execute on function public.is_admin() to authenticated, service_role;

-- rooms: residents see active rooms; admins see and manage all.
create policy rooms_select on public.rooms
  for select to authenticated
  using (active or (select public.is_admin()));
create policy rooms_insert_admin on public.rooms
  for insert to authenticated
  with check ((select public.is_admin()));
create policy rooms_update_admin on public.rooms
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- room_aliases: admin only.
create policy room_aliases_admin on public.room_aliases
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- admin_emails: admins can see the list; changes only via SQL.
create policy admin_emails_select_admin on public.admin_emails
  for select to authenticated
  using ((select public.is_admin()));

-- profiles: own profile, or all for admins. Only room_code is updatable.
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update_own_room on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

-- settings: everyone logged in can read the rules; admins edit them.
create policy settings_select on public.settings
  for select to authenticated
  using (true);
create policy settings_update_admin on public.settings
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
