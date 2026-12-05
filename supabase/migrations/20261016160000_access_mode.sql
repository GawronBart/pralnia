-- Access mode: during testing only listed testers (and admins) may sign in;
-- later the admin switches to "all students". Enforced by the database in two
-- Auth hooks: before_user_created (new accounts) and custom_access_token
-- (every login and every session refresh, so removing a tester cuts them off).

create type public.access_mode as enum ('testers', 'all_students');

alter table public.settings
  add column access_mode public.access_mode not null default 'testers';

grant update (access_mode) on public.settings to authenticated;

create table public.tester_emails (
  email text primary key check (email = lower(email) and public.is_allowed_email(email)),
  note text check (char_length(note) <= 100),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

alter table public.tester_emails enable row level security;
revoke all on public.tester_emails from anon, authenticated;
grant select, insert, delete on public.tester_emails to authenticated;
grant all on public.tester_emails to service_role;

create policy tester_emails_admin on public.tester_emails
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- The single access rule. Admins always pass.
create function public.email_has_access(email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_allowed_email(email) and (
    exists (select 1 from public.admin_emails a where a.email = lower($1))
    or (select s.access_mode from public.settings s) = 'all_students'
    or exists (select 1 from public.tester_emails t where t.email = lower($1))
  );
$$;

revoke execute on function public.email_has_access(text) from public, anon, authenticated;
grant execute on function public.email_has_access(text) to service_role, supabase_auth_admin;

-- For the app's data access layer: does the logged-in user still have access?
create function public.current_user_has_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select public.email_has_access(p.email) from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

revoke execute on function public.current_user_has_access() from public, anon;
grant execute on function public.current_user_has_access() to authenticated, service_role;

-- New accounts: format first, then access mode.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  email text := event -> 'user' ->> 'email';
begin
  if not public.is_allowed_email(email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Logowanie jest dostępne tylko dla adresów studenckich w formacie s123456@student.pg.edu.pl.'
    ));
  end if;
  if not public.email_has_access(email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Aplikacja jest w fazie testów – dostęp mają tylko zaproszeni testerzy.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;

-- Every token issuance (login with a code, session refresh).
create function public.hook_custom_access_token(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  user_email text;
begin
  select u.email into user_email from auth.users u where u.id = (event ->> 'user_id')::uuid;
  if user_email is null or not public.email_has_access(user_email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Aplikacja jest w fazie testów – dostęp mają tylko zaproszeni testerzy.'
    ));
  end if;
  return jsonb_build_object('claims', event -> 'claims');
end;
$$;

grant execute on function public.hook_custom_access_token(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_custom_access_token(jsonb) from public, anon, authenticated;
