-- Removing a tester (or switching back to testers mode) must cut off data
-- access right away, not only when their up-to-one-hour token expires.
-- Admin-only policies need no change: admins always have access.

drop policy rooms_select on public.rooms;
create policy rooms_select on public.rooms
  for select to authenticated
  using ((select public.current_user_has_access()) and (active or (select public.is_admin())));

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    (select public.current_user_has_access())
    and (id = (select auth.uid()) or (select public.is_admin()))
  );

drop policy profiles_update_own_room on public.profiles;
create policy profiles_update_own_room on public.profiles
  for update to authenticated
  using (
    (select public.current_user_has_access())
    and (id = (select auth.uid()) or (select public.is_admin()))
  )
  with check (id = (select auth.uid()) or (select public.is_admin()));

-- For the app: why a logged-in token may not use the app ('ok', 'no_account'
-- when the account was deleted, 'no_access' when access was revoked).
create function public.current_user_access_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p.id is null then 'no_account'
    when public.email_has_access(p.email) then 'ok'
    else 'no_access'
  end
  from (select 1) as one
  left join public.profiles p on p.id = auth.uid();
$$;

revoke execute on function public.current_user_access_status() from public, anon;
grant execute on function public.current_user_access_status() to authenticated;

drop policy settings_select on public.settings;
create policy settings_select on public.settings
  for select to authenticated
  using ((select public.current_user_has_access()));
