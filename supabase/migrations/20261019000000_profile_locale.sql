-- The language of push notifications and reminder emails: the last choice made
-- on any device (the app also keeps it in the "lang" cookie of that device).
-- Notifications for admins stay Polish, like the admin panel.

alter table public.profiles
  add column locale text not null default 'pl' constraint profiles_locale_check check (locale in ('pl', 'en'));

create function public.set_locale(locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if set_locale.locale is null or set_locale.locale not in ('pl', 'en') then
    raise exception 'Nieznany język' using errcode = '22023';
  end if;
  update public.profiles p set locale = set_locale.locale where p.id = me.id and p.locale <> set_locale.locale;
end;
$$;

revoke execute on function public.set_locale(text) from public, anon;
grant execute on function public.set_locale(text) to authenticated;

-- Residents to remind about a session, now with their language.
drop function public.session_recipients(uuid);

create function public.session_recipients(session_id uuid)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.locale
    from public.drying_sessions d
    join public.profiles p on p.room_code = d.room_code and p.room_joined_at <= d.started_at
   where d.id = session_recipients.session_id
     and public.email_has_access(p.email);
$$;

revoke execute on function public.session_recipients(uuid) from public, anon, authenticated;
grant execute on function public.session_recipients(uuid) to service_role;
